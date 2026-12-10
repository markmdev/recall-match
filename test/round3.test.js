// When a weekly check's answer for a unit changes while its request is open (Affected to Look at this unit, or the
// reverse), the request in Jira is told the new answer in place: its summary and the app's own answer part of its
// description, with a note of what changed. A retry changes nothing more, a person's words stay, and a request done
// in Jira, a closed task or a recall's record is never rewritten.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const sql = (await import("../ui/dev/forge/sql.js")).default;
const { rows, run } = await import("../src/app/db.js");
const { unitOf } = await import("../src/app/run.js");
const { recalls, textOf } = await import("../src/app/recalls.js");
const { description, summary } = await import("../src/app/tasks.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const fda = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.fda.gov/")) return fda(url, options);
  return Response.json({ meta: { results: { total: 0 } }, results: [] });
};
const week = async () => { await call("week.run"); return settled(); };
const plain = (node) => (node.type === "text" ? node.text : (node.content ?? []).map(plain).join(""));
const paragraphs = (doc) => doc.content.map(plain);

/** What an earlier build opened for this task: its summary and description for the answer it gave then. */
async function openedEarlier(task, answer, quote) {
  const [row] = await rows("SELECT * FROM units WHERE id = ?", task.unit_id);
  const unit = unitOf(row), recall = recalls().get(task.recall);
  const issue = site.issues.get(task.issue_key);
  issue.summary = summary(unit, answer);
  issue.description = description(unit, recall, answer, quote, (await textOf(task.recall)).action);
  await run("UPDATE tasks SET answer = ? WHERE unit_id = ? AND event = ?", answer, task.unit_id, task.event);
  return { unit, issue };
}

let toLook, toAffected, closed, doneInJira, noted, edited;

test("the sample loads; four open requests were opened under the other answer by an earlier build", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
  const open = await rows("SELECT * FROM tasks WHERE outcome IS NULL ORDER BY event, unit_id");
  const looks = open.filter((t) => t.answer === "check"), affected = open.filter((t) => t.answer === "yes");
  assert.ok(looks.length >= 3 && affected.length >= 2);
  [toLook, closed, doneInJira] = looks;
  [toAffected] = affected;
  const listed = { kind: "list", text: "Serial numbers: 1234, 5678", from: 0, to: 6, noun: "Serial", line: 1, lines: 1 };
  noted = await openedEarlier(toLook, "yes", listed);
  // A person's words in the description, and a note the app put at its head when someone looked and didn't find it.
  noted.issue.description.content.push({ type: "paragraph", content: [{ type: "text", text: "Agent: biomed has it on the cart in bay 4." }] });
  noted.issue.description.content.unshift({ type: "paragraph", content: [{ type: "text", text: "Not found yet: ", marks: [{ type: "strong" }] }, { type: "text", text: "Not in the NICU (Dana, Dec 9, 2026)." }] });
  edited = await openedEarlier(toAffected, "check", null);
  edited.issue.summary = "Infant warmer in bay 4 (moved): please check";                     // a person's own summary
  await openedEarlier(closed, "yes", listed);
  assert.equal((await call("task.close", { unit: closed.unit_id, event: closed.event, outcome: "removed", note: "Tagged out." })).problem, undefined);
  await openedEarlier(doneInJira, "yes", listed);
  site.issues.get(doneInJira.issue_key).done = true;
});

let before;
test("the weekly check tells each open request its changed answer, in place", async () => {
  before = { closed: structuredClone(site.issues.get(closed.issue_key)), done: structuredClone(site.issues.get(doneInJira.issue_key)), records: await rows("SELECT * FROM records") };
  assert.equal((await week()).failed, undefined);

  const look = site.issues.get(toLook.issue_key);
  assert.match(look.summary, /^Look at this unit: /);
  const said = paragraphs(look.description);
  assert.match(said[0], /^Answer changed: Recall Match opened this request as "Affected"\. It now says "Look at this unit"/);
  assert.match(said[1], /^Not found yet: /, "the app's own note stays");
  assert.ok(said.includes("Agent: biomed has it on the cart in bay 4."), "a person's words stay");
  assert.ok(!said.some((p) => /is on the recall's list:$/.test(p)), "the old Affected sentence is gone");
  assert.ok(said.some((p) => p.startsWith("Look at the unit itself")), "it says what to look at");
  assert.equal(said.filter((p) => p.startsWith("The unit: ")).length, 1);

  const affected = site.issues.get(toAffected.issue_key);
  assert.equal(affected.summary, "Infant warmer in bay 4 (moved): please check", "a summary a person wrote stays theirs");
  assert.match(paragraphs(affected.description)[0], /^Answer changed: Recall Match opened this request as "Look at this unit"\. It now says "Affected"/);

  const [stored] = await rows("SELECT answer, answer_was, answer_changed_at FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  assert.equal(stored.answer, "check");
  assert.equal(stored.answer_was, "yes");
  assert.ok(stored.answer_changed_at);
});

test("a closed task, a request done in Jira and the recalls' records are never rewritten", async () => {
  assert.deepEqual(site.issues.get(closed.issue_key), before.closed);
  assert.deepEqual(site.issues.get(doneInJira.issue_key), before.done);
  assert.deepEqual(await rows("SELECT * FROM records"), before.records);
  const [left] = await rows("SELECT answer FROM tasks WHERE unit_id = ? AND event = ?", doneInJira.unit_id, doneInJira.event);
  assert.equal(left.answer, "yes", "the app still holds what that request says");
});

test("a check cut off after Jira took the change tells it again without a second edit", async () => {
  const edits = site.edits;
  const prepare = sql.prepare;
  await run("UPDATE tasks SET answer = 'yes' WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);    // as if its write never landed
  const once = structuredClone(site.issues.get(toLook.issue_key));
  assert.equal((await week()).failed, undefined);
  sql.prepare = prepare;
  assert.deepEqual(site.issues.get(toLook.issue_key), once, "Jira already says it: nothing is edited again");
  assert.equal(site.edits, edits, "no edit was sent");
  const [stored] = await rows("SELECT answer FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  assert.equal(stored.answer, "check");
  assert.equal((await week()).failed, undefined);
  assert.equal(site.edits, edits, "a check with nothing changed sends nothing");
});

test("the recall page shows the change beside the unit", async () => {
  const page = await call("recall.page", { event: toLook.event });
  const unit = page.units.find((u) => u.unit.id === toLook.unit_id);
  assert.equal(unit.task.answer, "check");
  assert.equal(unit.task.answerWas, "yes");
  assert.ok(unit.task.answerChanged);
});
