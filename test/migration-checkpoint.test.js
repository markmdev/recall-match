// Forge's own migration runner notes each schema change once it has run. When that note is lost after the change took
// (a call cut off between the two), the next start runs the change again: it must take, so the site doesn't stay on
// the schema before.
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import test from "node:test";

const { MigrationRunner } = createRequire(import.meta.url)("@forge/sql/out/migration.js");
const { ddlOn } = await import("../ui/dev/forge/sql.js");
const db = new DatabaseSync(":memory:");
let cut = null;
const client = {
  async executeDDL(query) {
    if (query.startsWith("SELECT")) return { rows: db.prepare(query).all() };
    ddlOn(db, query.replace("BIGINT PRIMARY KEY AUTO_INCREMENT", "INTEGER PRIMARY KEY AUTOINCREMENT"));
    return { rows: [] };
  },
  prepare(query) {
    let args = [];
    const statement = {
      bindParams: (...values) => { args = values; return statement; },
      execute: async () => {
        if (cut && query.startsWith("INSERT INTO __migrations") && args[0] === cut) { cut = null; throw new Error("cut off after the change took"); }
        const made = db.prepare(query);
        return { rows: /^\s*select/i.test(query) ? made.all(...args) : (made.run(...args), []) };
      },
    };
    return statement;
  },
};
globalThis.checkpointSql = { client, runner: new MigrationRunner(client) };
const kvsURL = pathToFileURL(new URL("../ui/dev/forge/kvs.js", import.meta.url).pathname).href;
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@forge/sql") return { url: "data:text/javascript," + encodeURIComponent("export default globalThis.checkpointSql.client; export const migrationRunner = globalThis.checkpointSql.runner;"), shortCircuit: true };
  if (specifier === "@forge/kvs") return { url: kvsURL, shortCircuit: true };
  return next(specifier, context);
} });
const { kvs } = await import(kvsURL);
const { ready } = await import("../src/app/db.js");

test("a schema change whose note was lost after it took runs again on the next start, and the site moves on", async () => {
  // The site as the version before left it: its tables, and its migrations noted.
  const before = new MigrationRunner(client);
  for (const name of ["units", "tasks", "kept_tasks", "closed", "kept_closed", "records"]) before.enqueue(`v1_${name}`, "SELECT 1");
  db.exec("CREATE TABLE tasks (unit_id VARCHAR(64), event VARCHAR(16), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32))");
  db.exec("CREATE TABLE kept_tasks (list VARCHAR(140), unit_id VARCHAR(64), event VARCHAR(16), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32))");
  db.exec("CREATE TABLE closed (event VARCHAR(16), closed_at VARCHAR(32), closed_by VARCHAR(190))");
  db.exec("CREATE TABLE kept_closed (list VARCHAR(140), event VARCHAR(16), closed_at VARCHAR(32), closed_by VARCHAR(190))");
  await kvs.set("schema", "4");

  cut = "v2_tasks_answer_was";
  await assert.rejects(ready(), /checkpoint/i);
  assert.equal(await kvs.get("schema"), "4");
  assert.equal(db.prepare("SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'answer_was'").all().length, 1, "the change took");
  assert.equal(db.prepare("SELECT 1 FROM __migrations WHERE name = 'v2_tasks_answer_was'").all().length, 0, "its note didn't");

  await ready();
  assert.equal(await kvs.get("schema"), "6");
  assert.equal(db.prepare("SELECT 1 FROM __migrations WHERE name = 'v2_tasks_answer_was'").all().length, 1);
  assert.equal(db.prepare("SELECT 1 FROM pragma_table_info('kept_tasks') WHERE name = 'comment_state'").all().length, 1);
  assert.equal(db.prepare("SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'jira_missing'").all().length, 1);
});
