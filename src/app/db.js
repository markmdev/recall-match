// What the app keeps, in Forge SQL: the units as last read from Assets, the links between their models and the
// recalls, each unit's answer for each linked recall, the task opened for each unit of each recall, and what the
// weekly check brought from the FDA since the app's own copy of the recalls was made, with the readings the site paid for.
import { kvs } from "@forge/kvs";
import sql, { migrationRunner } from "@forge/sql";

const SCHEMA = "6";
const TABLES = {
  units: "CREATE TABLE IF NOT EXISTS units (id VARCHAR(64) PRIMARY KEY, object_key VARCHAR(64), tag VARCHAR(64), kind VARCHAR(190), maker VARCHAR(190), model VARCHAR(190), serial VARCHAR(190), place VARCHAR(190), owner VARCHAR(190))",
  links: "CREATE TABLE IF NOT EXISTS links (maker VARCHAR(150) NOT NULL, model VARCHAR(150) NOT NULL, recall VARCHAR(20) NOT NULL, event VARCHAR(16), kind VARCHAR(8), spelled VARCHAR(190), state VARCHAR(12), decided_by VARCHAR(190), decided_at VARCHAR(32), PRIMARY KEY (maker, model, recall))",
  answers: "CREATE TABLE IF NOT EXISTS answers (unit_id VARCHAR(64) NOT NULL, recall VARCHAR(20) NOT NULL, event VARCHAR(16) NOT NULL, answer VARCHAR(6) NOT NULL, read_by VARCHAR(60), quote TEXT, PRIMARY KEY (unit_id, recall))",
  tasks: "CREATE TABLE IF NOT EXISTS tasks (unit_id VARCHAR(64) NOT NULL, event VARCHAR(16) NOT NULL, recall VARCHAR(20), answer VARCHAR(6), issue_key VARCHAR(32), issue_id VARCHAR(32), opened_at VARCHAR(32), due VARCHAR(10), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32), PRIMARY KEY (unit_id, event))",
  closed: "CREATE TABLE IF NOT EXISTS closed (event VARCHAR(16) PRIMARY KEY, closed_at VARCHAR(32), closed_by VARCHAR(190))",
  added: "CREATE TABLE IF NOT EXISTS added (number VARCHAR(20) PRIMARY KEY, event VARCHAR(16), line MEDIUMTEXT)",
  added_text: "CREATE TABLE IF NOT EXISTS added_text (number VARCHAR(20) NOT NULL, part INT NOT NULL, body MEDIUMTEXT, PRIMARY KEY (number, part))",
  classes: "CREATE TABLE IF NOT EXISTS classes (number VARCHAR(20) PRIMARY KEY, class VARCHAR(4))",
  kept_tasks: "CREATE TABLE IF NOT EXISTS kept_tasks (list VARCHAR(140) NOT NULL, unit_id VARCHAR(64) NOT NULL, event VARCHAR(16) NOT NULL, recall VARCHAR(20), answer VARCHAR(6), issue_key VARCHAR(32), issue_id VARCHAR(32), opened_at VARCHAR(32), due VARCHAR(10), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32), PRIMARY KEY (list, unit_id, event))",
  kept_closed: "CREATE TABLE IF NOT EXISTS kept_closed (list VARCHAR(140) NOT NULL, event VARCHAR(16) NOT NULL, closed_at VARCHAR(32), closed_by VARCHAR(190), PRIMARY KEY (list, event))",
  off_list: "CREATE TABLE IF NOT EXISTS off_list (list VARCHAR(140) NOT NULL, id VARCHAR(64) NOT NULL, object_key VARCHAR(64), tag VARCHAR(64), kind VARCHAR(190), maker VARCHAR(190), model VARCHAR(190), serial VARCHAR(190), place VARCHAR(190), owner VARCHAR(190), PRIMARY KEY (list, id))",
  kept_links: "CREATE TABLE IF NOT EXISTS kept_links (list VARCHAR(140) NOT NULL, maker VARCHAR(150) NOT NULL, model VARCHAR(150) NOT NULL, recall VARCHAR(20) NOT NULL, event VARCHAR(16), kind VARCHAR(8), spelled VARCHAR(190), state VARCHAR(12), decided_by VARCHAR(190), decided_at VARCHAR(32), PRIMARY KEY (list, maker, model, recall))",
  readings: "CREATE TABLE IF NOT EXISTS readings (number VARCHAR(20) PRIMARY KEY, code_hash VARCHAR(40), body MEDIUMTEXT)",
  records: "CREATE TABLE IF NOT EXISTS records (event VARCHAR(16) NOT NULL, closed_at VARCHAR(32) NOT NULL, closed_by VARCHAR(190), list VARCHAR(190), sample TINYINT, body MEDIUMTEXT, PRIMARY KEY (event, closed_at))",
  // Each close of a recall's record, once: the same answers closed after the same earlier record are one close, so
  // two presses at once make one record. follows: the earlier record's closed_at, "" for the first.
  closures: "CREATE TABLE IF NOT EXISTS closures (event VARCHAR(16) NOT NULL, list VARCHAR(190) NOT NULL, follows VARCHAR(32) NOT NULL, closure VARCHAR(40) NOT NULL, closed_at VARCHAR(32) NOT NULL, closed_by VARCHAR(190), PRIMARY KEY (event, list, follows, closure))",
  // A request someone asked to replace, with its task as it stood (what was done, by whom), kept for good: new_key
  // is the request that took its place once Jira opened it.
  replaced: "CREATE TABLE IF NOT EXISTS replaced (unit_id VARCHAR(64) NOT NULL, event VARCHAR(16) NOT NULL, issue_key VARCHAR(32) NOT NULL, task MEDIUMTEXT, replaced_by VARCHAR(190), replaced_at VARCHAR(32), new_key VARCHAR(32), PRIMARY KEY (unit_id, event, issue_key))",
};

// What a task holds beyond its first columns: Jira's status when what was done was recorded, whether the app moved
// it there, and the last time someone looked for the unit and didn't find it, which leaves the task open, with the
// status the app reopened its request to when Jira held it as done, and when a check found a changed answer for an
// open request: the answer before, when, and the comment that tells the request (pending until Jira has it, added,
// or done when Jira held the request as done), with what Jira said when it refused it; and jira_missing, when what
// was done was recorded here because the request was gone from Jira and its unit gone from the list.
const ADDED = { jira_status: "VARCHAR(64)", jira_moved: "TINYINT", searched_by: "VARCHAR(190)", searched_at: "VARCHAR(32)", searched_note: "TEXT", searched_reopened: "VARCHAR(64)", answer_was: "VARCHAR(6)", answer_changed_at: "VARCHAR(32)", comment_state: "VARCHAR(12)", comment_body: "TEXT", comment_problem: "VARCHAR(300)", jira_missing: "TINYINT" };

// A unit "Not found" was once a way to close its task. It never resolved the unit, so such a task is open again,
// with the search kept, and a recall it closed is open again too. Records already made stay as they were made.
const NOT_FOUND = (table) => `UPDATE ${table} SET searched_by = closed_by, searched_at = closed_at, searched_note = note, outcome = NULL, note = NULL, closed_by = NULL, closed_at = NULL WHERE outcome = 'missing'`;

/** Makes the tables on first use, and changes them once where a later version needs it. */
export async function ready() {
  if ((await kvs.get("schema")) === SCHEMA) return;
  let run = migrationRunner;
  for (const [name, ddl] of Object.entries(TABLES)) run = run.enqueue(`v1_${name}`, ddl);
  // Each change can run again: Forge may lose the note that one ran after the change itself took.
  for (const table of ["tasks", "kept_tasks"]) for (const [column, type] of Object.entries(ADDED)) run = run.enqueue(`v2_${table}_${column}`, `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`);
  await run.run();
  // Forge runs migrations as schema changes only, so the rows change here, in an order a second run repeats safely.
  await rows("DELETE FROM closed WHERE event IN (SELECT event FROM tasks WHERE outcome = 'missing')");
  await rows("DELETE FROM kept_closed WHERE EXISTS (SELECT 1 FROM kept_tasks t WHERE t.list = kept_closed.list AND t.event = kept_closed.event AND t.outcome = 'missing')");
  for (const table of ["tasks", "kept_tasks"]) await rows(NOT_FOUND(table));
  await kvs.set("schema", SCHEMA);
}

export async function rows(query, ...params) {
  const statement = sql.prepare(query);
  return (await (params.length ? statement.bindParams(...params) : statement).execute()).rows;
}
export const run = rows;

/** Inserts many rows, replacing ones with the same key: 50 to a statement, or fewer where rows are large. */
export async function put(table, columns, list, each = 50) {
  for (let n = 0; n < list.length; n += each) {
    const part = list.slice(n, n + each);
    await run(`REPLACE INTO ${table} (${columns.join(", ")}) VALUES ${part.map(() => `(${columns.map(() => "?").join(", ")})`).join(", ")}`, ...part.flat());
  }
}

/** Forgets a hospital: its units and everything said about them. What came from the FDA, and each closed recall's record, stay. */
export async function empty() {
  for (const table of ["units", "links", "answers", "tasks", "closed"]) await run(`DELETE FROM ${table}`);
}

const TASK = "unit_id, event, recall, answer, issue_key, issue_id, opened_at, due, outcome, note, closed_by, closed_at, jira_status, jira_moved, searched_by, searched_at, searched_note, searched_reopened, answer_was, answer_changed_at, comment_state, comment_body, comment_problem, jira_missing", CLOSED = "event, closed_at, closed_by", LINK = "maker, model, recall, event, kind, spelled, state, decided_by, decided_at";

const UNIT = "id, object_key, tag, kind, maker, model, serial, place, owner";

export const rememberUnits = (list) => run(`REPLACE INTO off_list (list, ${UNIT}) SELECT ?, ${UNIT} FROM units WHERE id IN (SELECT unit_id FROM tasks)`, list);

export const onListAgain = (list) => run("DELETE FROM off_list WHERE list = ? AND id IN (SELECT id FROM units)", list);

export const offList = (list) => rows(`SELECT ${UNIT} FROM off_list WHERE list = ?`, list);

export async function keep(list) {
  await rememberUnits(list);
  await run(`REPLACE INTO kept_tasks (list, ${TASK}) SELECT ?, ${TASK} FROM tasks`, list);
  await run(`REPLACE INTO kept_closed (list, ${CLOSED}) SELECT ?, ${CLOSED} FROM closed`, list);
  await run(`REPLACE INTO kept_links (list, ${LINK}) SELECT ?, ${LINK} FROM links WHERE state IN ('confirmed', 'rejected')`, list);
}

export const listKey = (list) => `${list.schemaId}:${list.typeId}`;

export async function restore(list) {
  const open = (await rows("SELECT DISTINCT recall FROM kept_tasks WHERE list = ? AND outcome IS NULL", list)).map((t) => t.recall);
  await run(`REPLACE INTO tasks (${TASK}) SELECT ${TASK} FROM kept_tasks WHERE list = ?`, list);
  await run(`REPLACE INTO closed (${CLOSED}) SELECT ${CLOSED} FROM kept_closed WHERE list = ?`, list);
  await run(`REPLACE INTO links (${LINK}) SELECT ${LINK} FROM kept_links WHERE list = ?`, list);
  for (const table of ["kept_tasks", "kept_closed", "kept_links"]) await run(`DELETE FROM ${table} WHERE list = ?`, list);
  return open;
}
