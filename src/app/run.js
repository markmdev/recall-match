// The check: read the hospital's units from Assets, ask the recalls about them, keep the answers, open the tasks.
import { kvs } from "@forge/kvs";
import { check, linkKey } from "../check/check.js";
import { readUnits } from "./assets.js";
import { listKey, onListAgain, put, rememberUnits, rows, run } from "./db.js";
import { asApp, asUser } from "./http.js";
import { closeTask, openTasks, retell } from "./jira.js";
import { fresh, recalls, textOf } from "./recalls.js";
import { description, done, dueOn, retold, summary } from "./tasks.js";
import { bringNew, readUnread } from "./week.js";

export const ORDER = { no: 0, check: 1, yes: 2 };
const UNIT = ["id", "object_key", "tag", "kind", "maker", "model", "serial", "place", "owner"];
export const unitOf = (row) => ({ id: row.id, key: row.object_key, tag: row.tag, type: row.kind, maker: row.maker, model: row.model, serial: row.serial, where: row.place, owner: row.owner });

/** Reads the equipment list from Assets again and keeps it. Returns its units. */
export async function readList(setup) {
  const units = await readUnits(asApp(), setup.list), list = listKey(setup.list);
  await rememberUnits(list);
  await run("DELETE FROM units");
  await put("units", UNIT, units.map((u) => [u.id, u.key, u.tag, u.type, u.maker, u.model, u.serial, u.where, u.owner]));
  await onListAgain(list);
  return units;
}

/**
 * Asks these recall lines about these units, keeps the links and answers, and opens a task for each unit of each
 * recall the FDA posted (an event, which may have several product lines) that has none yet: the strongest answer
 * among its lines, with that line quoted. Returns { links, answers, opened, refused }: refused, each unit whose
 * request Jira wouldn't open, with what Jira said. It has no task, so the next check asks Jira again.
 */
export async function ask(setup, units, lines) {
  const store = recalls();
  const decided = await rows("SELECT maker, model, recall, state, decided_by, decided_at FROM links WHERE state IN ('confirmed', 'rejected')");
  const said = new Map(decided.map((d) => [linkKey(d.maker, d.model, d.recall), d]));
  const { links, answers } = await check(units, lines, textOf, new Map([...said].map(([key, d]) => [key, d.state])), store.recalls);
  await put("links", ["maker", "model", "recall", "event", "kind", "spelled", "state", "decided_by", "decided_at"], links.map((l) => {
    const d = said.get(linkKey(l.maker, l.model, l.recall));
    return [l.maker, l.model, l.recall, store.get(l.recall).event, l.kind, l.as, l.state, d?.decided_by ?? null, d?.decided_at ?? null];
  }));
  await put("answers", ["unit_id", "recall", "event", "answer", "read_by", "quote"], answers.map((a) => [a.unit.id, a.recall, store.get(a.recall).event, a.answer, a.by, a.quote ? JSON.stringify(a.quote) : null]));

  const strongest = strongestOf(store, answers);
  const have = new Set((await rows("SELECT unit_id, event FROM tasks")).map((t) => t.unit_id + " " + t.event));
  const fresh = [...strongest.values()].filter((a) => a.answer !== "no" && !have.has(a.unit.id + " " + a.event));
  let opened = [], refused = [];
  if (fresh.length) {
    const now = new Date();
    const made = await openTasks(asApp(), setup.project, fresh.map((a) => {
      const recall = store.get(a.recall);       // its texts are at hand: the check has just read them
      return { summary: summary(a.unit, a.answer), description: description(a.unit, recall, a.answer, a.quote, store.text(a.recall).action), due: dueOn(recall.class, now), labels: ["recall-match", `recall-${a.recall}`], recallClass: recall.class, owner: a.unit.owner, unit: { id: a.unit.id, title: [a.unit.tag, a.unit.type || a.unit.model, a.unit.where].filter(Boolean).join(" · ") } };
    }));
    opened = fresh.map((a, n) => made[n]?.key && { unit: a.unit, event: a.event, recall: a.recall, answer: a.answer, key: made[n].key, id: made[n].id }).filter(Boolean);
    refused = fresh.map((a, n) => made[n]?.refused && { unit: a.unit.id, event: a.event, why: made[n].refused }).filter(Boolean);
    await put("tasks", ["unit_id", "event", "recall", "answer", "issue_key", "issue_id", "opened_at", "due"],
      opened.map((t) => [t.unit.id, t.event, t.recall, t.answer, t.key, t.id, now.toISOString(), dueOn(store.get(t.recall).class, now)]));
  }
  // A recall with a unit still to deal with, or one whose request Jira refused, is not closed.
  await run("DELETE FROM closed WHERE event IN (SELECT event FROM tasks WHERE outcome IS NULL)");
  for (const event of new Set(refused.map((r) => r.event))) await run("DELETE FROM closed WHERE event = ?", event);
  return { links, answers, opened, refused };
}

/** Each unit's strongest answer for each recall event among these answers, with its line's quote: Map of "unit event". */
function strongestOf(store, answers) {
  const strongest = new Map();
  for (const a of answers) {
    const event = store.get(a.recall).event, key = a.unit.id + " " + event, had = strongest.get(key);
    if (!had || ORDER[a.answer] > ORDER[had.answer] || (a.answer === had.answer && !had.quote && a.quote)) strongest.set(key, { ...a, event });
  }
  return strongest;
}

const SAID = new Set(["yes", "check"]);

/**
 * Each open request whose unit's answer changed between Affected and Look at this unit since the request last said
 * it is told the new one in Jira, in place (tasks.js says what changes), and then the task keeps the answer its
 * request now says. Jira is told first: a check cut off before the task is written tells it again, and Jira, which
 * already says it, gets no edit. A request done in Jira, or one Jira won't edit, keeps its answer, and the recall
 * page says so; a closed task is never told again, nor is a recall's record. Only the whole check tells them: it has
 * every line of each recall in hand, where asking one line (after a model name is confirmed) could find a weaker
 * answer than the recall's. Returns how many were told.
 */
async function tellAgain(store, strongest) {
  const open = await rows("SELECT unit_id, event, answer, issue_key FROM tasks WHERE outcome IS NULL AND issue_key IS NOT NULL");
  const at = new Date().toISOString();
  let told = 0;
  for (const t of open) {
    const now = strongest.get(t.unit_id + " " + t.event);
    if (!now || !SAID.has(t.answer) || !SAID.has(now.answer) || now.answer === t.answer) continue;
    const recall = store.get(now.recall);
    try {
      const said = await retell(asApp(), t.issue_key, (fields) => retold(fields, now.unit, recall, t.answer, now.answer, now.quote, store.text(now.recall).action));
      if (said.done) continue;
      await run("UPDATE tasks SET answer = ?, answer_was = ?, answer_changed_at = ? WHERE unit_id = ? AND event = ? AND answer = ?", now.answer, t.answer, at, t.unit_id, t.event, t.answer);
      told++;
    } catch (error) {
      console.error("request", t.issue_key, "wasn't told its unit's new answer", String(error.message ?? error).slice(0, 300));
    }
  }
  return told;
}

/**
 * The whole check, as after a new list: every recall line asked about every unit. report(step) tells the page.
 * before(units, store): work that needs the list as just read, before the units are asked about.
 */
export async function runCheck(report, before) {
  const setup = await kvs.get("setup");
  if (!setup?.list) throw new Error("There is no equipment list to check yet.");
  await report("Reading the equipment list from Assets");
  const units = await readList(setup);
  const store = await fresh();
  const extra = before ? await before(units, store) : {};
  await report(`Asking ${store.recalls.length.toLocaleString("en-US")} recall lines about ${units.length.toLocaleString("en-US")} units`);
  await run("DELETE FROM links WHERE state IN ('exact', 'asked')");
  await run("DELETE FROM answers");
  const { links, answers, opened, refused } = await ask(setup, units, store.recalls);
  const told = await tellAgain(store, strongestOf(store, answers));
  return { units: units.length, links: links.length, answers: answers.length, opened: opened.length, refused: refused.length, told, ...(refused.length ? { why: refused[0].why } : {}), ...extra };
}

/**
 * The weekly check: what the FDA posted since comes in first, then the whole check, so a unit added to the list
 * since is asked about every recall too. Returns the check's result with `week`: what came in and what it named.
 */
export async function runWeek(report) {
  const until = Date.now() + 600000;      // when the AI's reading stops, so the rest of the check has time
  await report("Asking the FDA for the recalls it posted since the last check");
  const { summary, lines } = await bringNew(report);
  const { reading, ...result } = await runCheck(report, async (units, store) => ({ reading: await readUnread(store, units, until, new Set(lines.map((l) => l.number)), report) }));
  const named = lines.length ? await rows(`SELECT DISTINCT event FROM links WHERE recall IN (${lines.map(() => "?").join(", ")})`, ...lines.map((l) => l.number)) : [];
  return { ...result, week: { ...summary, ...reading, named: named.length } };
}

/**
 * A person takes back an answer on a model's name: the name waits for an answer again, that recall's answers for the
 * model's units go, and each open task no other line of the recall still stands behind is closed, saying why.
 * Returns { closed, left }: the tasks closed, and those Jira's workflow wouldn't close.
 */
export async function undo({ maker, model, recall }, by, zone) {
  const [link] = await rows("SELECT state FROM links WHERE maker = ? AND model = ? AND recall = ? AND kind = 'loose'", maker, model, recall);
  if (!link || (link.state !== "confirmed" && link.state !== "rejected")) return { closed: [], left: [] };
  const ids = (await rows("SELECT id FROM units WHERE maker = ? AND model = ?", maker, model)).map((u) => u.id);
  const closed = [], left = [];
  if (link.state === "confirmed" && ids.length) {
    const some = ids.map(() => "?").join(", "), event = recalls().get(recall).event;
    const still = new Set((await rows(`SELECT unit_id FROM answers WHERE event = ? AND recall <> ? AND answer <> 'no' AND unit_id IN (${some})`, event, recall, ...ids)).map((a) => a.unit_id));
    const open = (await rows(`SELECT unit_id, issue_key FROM tasks WHERE event = ? AND outcome IS NULL AND unit_id IN (${some})`, event, ...ids)).filter((t) => !still.has(t.unit_id));
    const at = new Date().toISOString(), why = `Opened by mistake: ${recall} doesn't name the model ${model}, as was first answered.`;
    for (const t of open) {
      if (t.issue_key && (await closeTask(asUser(), t.issue_key, done(why, by, at, zone))).stuck) { left.push(t.issue_key); continue; }
      if (t.issue_key) closed.push(t.issue_key);
      await run("DELETE FROM tasks WHERE unit_id = ? AND event = ?", t.unit_id, event);
    }
    await run(`DELETE FROM answers WHERE recall = ? AND unit_id IN (${some})`, recall, ...ids);
  }
  await run("UPDATE links SET state = 'asked', decided_by = NULL, decided_at = NULL WHERE maker = ? AND model = ? AND recall = ?", maker, model, recall);
  return { closed, left };
}

/** A person's answer on a model's name: kept, and when it is yes, that model's units are asked about that recall now. */
export async function decide({ maker, model, recall }, yes, by) {
  const setup = await kvs.get("setup");
  await run("UPDATE links SET state = ?, decided_by = ?, decided_at = ? WHERE maker = ? AND model = ? AND recall = ?", yes ? "confirmed" : "rejected", by, new Date().toISOString(), maker, model, recall);
  if (!yes) return { answers: [], opened: [] };
  const units = (await rows("SELECT * FROM units WHERE maker = ? AND model = ?", maker, model)).map(unitOf);
  const { answers, opened, refused } = await ask(setup, units, [recalls().get(recall)]);
  return { answers: answers.map((a) => ({ unit: a.unit, answer: a.answer })), opened: opened.map((t) => ({ unit: t.unit, key: t.key, answer: t.answer })), refused: refused.length };
}
