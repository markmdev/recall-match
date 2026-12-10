// When a weekly check's answer for a unit changes while its request is open (Affected to Look at this unit, or the
// reverse), the request in Jira gets a comment that says so, and why. Its summary and description are never changed,
// a check cut off after Jira took the comment adds no second one, a request done in Jira gets none, and a closed task
// or a recall's record is never told again.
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

let toLook, toAffected, closed, doneInJira, noted, edited, refused;

test("the sample loads; open requests were opened under the other answer by an earlier build", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
  const open = await rows("SELECT * FROM tasks WHERE outcome IS NULL ORDER BY event, unit_id");
  const looks = open.filter((t) => t.answer === "check"), affected = open.filter((t) => t.answer === "yes");
  assert.ok(looks.length >= 4 && affected.length >= 2);
  [toLook, closed, doneInJira, refused] = looks;
  [toAffected] = affected;
  const listed = { kind: "list", text: "Serial numbers: 1234, 5678", from: 0, to: 6, noun: "Serial", line: 1, lines: 1 };
  noted = await openedEarlier(toLook, "yes", listed);
  // A person's words in the description, at its head, among the app's and at its end.
  noted.issue.description.content.unshift({ type: "paragraph", content: [{ type: "text", text: "Clinical: only spare warmer in the NICU; call the charge nurse first." }] });
  noted.issue.description.content.splice(2, 0, { type: "paragraph", content: [{ type: "text", text: "Biomed: serial plate worn, read it from the service log." }] });
  noted.issue.description.content.push({ type: "paragraph", content: [{ type: "text", text: "Agent: biomed has it on the cart in bay 4." }] });
  edited = await openedEarlier(toAffected, "check", null);
  edited.issue.summary = "Infant warmer in bay 4 (moved): please check";                     // a person's own summary
  await openedEarlier(closed, "yes", listed);
  assert.equal((await call("task.close", { unit: closed.unit_id, event: closed.event, outcome: "removed", note: "Tagged out." })).problem, undefined);
  await openedEarlier(doneInJira, "yes", listed);
  site.issues.get(doneInJira.issue_key).done = true;
  await openedEarlier(refused, "yes", listed);
  site.down.add(refused.issue_key);                                                           // Jira doesn't answer for it
});

let before;
const fields = (key) => { const { summary, description } = site.issues.get(key); return structuredClone({ summary, description }); };
test("the weekly check adds one comment to each open request whose answer changed, and changes nothing else on it", async () => {
  before = { look: fields(toLook.issue_key), affected: fields(toAffected.issue_key), closed: structuredClone(site.issues.get(closed.issue_key)), done: structuredClone(site.issues.get(doneInJira.issue_key)), records: await rows("SELECT * FROM records") };
  assert.equal((await week()).failed, undefined);

  const look = site.issues.get(toLook.issue_key);
  assert.deepEqual(fields(toLook.issue_key), before.look, "its summary and description, a person's words among them, are as they were");
  assert.equal(look.comments.length, 1);
  const said = paragraphs(look.comments[0].body);
  assert.match(said[0], /^Answer changed: Recall Match's check on .* now says "Look at this unit" for this unit, where before it said "Affected"/);
  assert.ok(said.some((p) => p.startsWith("Look at the unit itself")), "with what to look at");

  const affected = site.issues.get(toAffected.issue_key);
  assert.deepEqual(fields(toAffected.issue_key), before.affected);
  assert.match(paragraphs(affected.comments[0].body)[0], /now says "Affected" for this unit, where before it said "Look at this unit"/);

  const [stored] = await rows("SELECT answer, answer_was, answer_changed_at, comment_state FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  assert.deepEqual({ ...stored, answer_changed_at: Boolean(stored.answer_changed_at) }, { answer: "check", answer_was: "yes", answer_changed_at: true, comment_state: "added" });
});

test("a request done in Jira gets no comment; a closed task and the recalls' records are never told again", async () => {
  assert.deepEqual(site.issues.get(closed.issue_key), before.closed);
  assert.deepEqual(site.issues.get(doneInJira.issue_key), before.done);
  assert.deepEqual(await rows("SELECT * FROM records"), before.records);
  const [left] = await rows("SELECT answer, comment_state FROM tasks WHERE unit_id = ? AND event = ?", doneInJira.unit_id, doneInJira.event);
  assert.deepEqual({ ...left }, { answer: "check", comment_state: "done" });
});

test("a comment Jira didn't take stays pending, with what went wrong, and the next check adds it", async () => {
  const [waiting] = await rows("SELECT comment_state, comment_problem FROM tasks WHERE unit_id = ? AND event = ?", refused.unit_id, refused.event);
  assert.deepEqual({ ...waiting }, { comment_state: "pending", comment_problem: "Jira didn't answer" });
  site.down.delete(refused.issue_key);
  assert.equal((await week()).failed, undefined);
  assert.equal(site.issues.get(refused.issue_key).comments.length, 1);
  assert.equal((await rows("SELECT comment_state FROM tasks WHERE unit_id = ? AND event = ?", refused.unit_id, refused.event))[0].comment_state, "added");
});

test("a check cut off after Jira took the comment finds it next time instead of adding a second", async () => {
  const posted = site.posted, prepare = sql.prepare;
  const [earlier] = await rows("SELECT * FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  // As if the change had just been found and Jira took its comment, but the note that it did never landed.
  await run("UPDATE tasks SET comment_state = 'pending' WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  sql.prepare = (query) => { if (query.startsWith("UPDATE tasks SET comment_state = ?")) { sql.prepare = prepare; throw new Error("cut off"); } return prepare(query); };
  assert.equal((await week()).failed, undefined);
  sql.prepare = prepare;
  assert.equal(site.posted, posted, "no second comment");
  assert.equal((await rows("SELECT comment_state FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event))[0].comment_state, "pending", "cut off again before its note: still pending");
  assert.equal((await week()).failed, undefined);
  assert.equal(site.posted, posted, "found again, not added again");
  assert.equal(site.issues.get(toLook.issue_key).comments.length, 1);
  const [now] = await rows("SELECT comment_state, comment_problem, answer_changed_at FROM tasks WHERE unit_id = ? AND event = ?", toLook.unit_id, toLook.event);
  assert.deepEqual({ ...now }, { comment_state: "added", comment_problem: null, answer_changed_at: earlier.answer_changed_at });
  assert.equal((await week()).failed, undefined);
  assert.equal(site.posted, posted, "a check with nothing changed adds nothing");
});

test("the recall page shows the change beside the unit, and what became of its comment", async () => {
  const unit = (await call("recall.page", { event: toLook.event })).units.find((u) => u.unit.id === toLook.unit_id);
  assert.deepEqual([unit.task.answer, unit.task.answerWas, Boolean(unit.task.answerChanged), unit.task.comment], ["check", "yes", true, "added"]);
  const done = (await call("recall.page", { event: doneInJira.event })).units.find((u) => u.unit.id === doneInJira.unit_id);
  assert.equal(done.task.comment, "done");
});
