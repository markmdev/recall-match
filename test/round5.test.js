// A request missing from Jira for a unit that has left the equipment list gets no replacement it can't have: the app
// says so, and lets someone record what was done here, which closes the recall. And an answer change whose comment
// Jira hasn't taken yet keeps it until it lands; if the answer comes back before then, nothing is posted at all.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const { rows } = await import("../src/app/db.js");
const { unitOf } = await import("../src/app/run.js");
const { recalls, textOf } = await import("../src/app/recalls.js");
const { check, linkKey } = await import("../src/check/check.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const fda = globalThis.fetch;
globalThis.fetch = async (url, options) => (String(url).startsWith("https://api.fda.gov/") ? Response.json({ meta: { results: { total: 0 } }, results: [] }) : fda(url, options));
const week = async () => { await call("week.run"); return settled(); };
const task = async (t) => ({ ...(await rows("SELECT answer, answer_was, comment_state, comment_problem FROM tasks WHERE unit_id = ? AND event = ?", t.unit_id, t.event))[0] });
const unitOn = async (event, unit) => (await call("recall.page", { event })).units.find((u) => u.unit.id === unit);
const closeOthers = async (event, but) => {
  for (const u of (await call("recall.page", { event })).units.filter((u) => u.task && !u.task.outcome && u.unit.id !== but)) {
    assert.equal((await call("task.close", { unit: u.unit.id, event, outcome: "removed", note: "Tagged out." })).problem, undefined);
  }
};

test("the sample loads", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
});

test("a request gone from Jira for a unit off the list: no replacement is offered or promised, and what was done can be recorded here", async () => {
  const [one, two] = (await call("recalls.mine")).filter((r) => r.open > 1 && !r.closed);
  for (const recall of [one, two]) {
    const target = (await call("recall.page", { event: recall.event })).units.find((u) => u.task && !u.task.outcome);
    const unit = target.unit.id, key = target.task.key;
    site.issues.delete(key);
    if (recall === one) {
      // Off the list first: the app sees it go at the next check, and won't promise a replacement.
      site.sample = site.sample.filter((u) => u.id !== unit);
      assert.equal((await week()).failed, undefined);
      assert.match((await call("task.replace", { unit, event: recall.event })).problem, /no longer on the equipment list/);
    } else {
      // A replacement asked for while the unit was on the list, which then left it before the check could open one.
      site.sample = site.sample.filter((u) => u.id !== unit);
      assert.equal((await call("task.replace", { unit, event: recall.event })).problem, undefined);
      assert.equal((await settled()).failed, undefined);
    }
    const shown = await unitOn(recall.event, unit);
    assert.ok(shown.unit.gone && shown.task.missingInJira);
    assert.equal(shown.task.offerReplace, false, "the page offers no new request");
    assert.equal(shown.task.promisedReplace, false, "and promises none");
    assert.equal((await call("task.close", { unit, event: recall.event, outcome: "removed", note: "Left with the vendor." })).problem, undefined);
    const closed = await unitOn(recall.event, unit);
    assert.deepEqual([closed.task.outcome, closed.task.note, closed.task.jiraMissing], ["removed", "Left with the vendor.", true]);
    await closeOthers(recall.event, unit);
    const page = await call("recall.page", { event: recall.event });
    assert.deepEqual(page.holds, [], "nothing holds the recall");
    assert.equal((await call("recall.close", { event: recall.event })).problem, undefined);
    assert.ok((await call("recall.page", { event: recall.event })).closed);
    assert.ok(!(await call("results")).first.list.some((e) => e.event === recall.event), "Result counts it done");
  }
});

test("a request restored from Jira's trash and closed there again stops counting as recorded without Jira", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 1 && !r.closed);
  const target = (await call("recall.page", { event: recall.event })).units.find((u) => u.task && !u.task.outcome);
  const unit = target.unit.id, key = target.task.key, saved = site.issues.get(key);
  site.issues.delete(key);
  site.sample = site.sample.filter((u) => u.id !== unit);
  assert.equal((await week()).failed, undefined);
  assert.equal((await call("task.close", { unit, event: recall.event, outcome: "removed", note: "Left with the vendor." })).problem, undefined);
  assert.equal((await unitOn(recall.event, unit)).task.jiraMissing, true);
  site.issues.set(key, saved);
  assert.equal((await call("task.close", { unit, event: recall.event, outcome: "corrected", note: "Back from the vendor." })).problem, undefined);
  assert.equal((await unitOn(recall.event, unit)).task.jiraMissing, false, "the new outcome was recorded through Jira");
  site.issues.delete(key);
  assert.ok((await call("recall.page", { event: recall.event })).holds.length > 0, "deleting it again holds the recall");
});

test("what was done, recorded after a replacement was asked for, isn't overwritten when the unit comes back to the list", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 1 && !r.closed);
  const target = (await call("recall.page", { event: recall.event })).units.find((u) => u.task && !u.task.outcome);
  const unit = target.unit.id, key = target.task.key, back = site.sample.find((u) => u.id === unit), saved = site.issues.get(key);
  site.issues.delete(key);
  site.sample = site.sample.filter((u) => u.id !== unit);
  assert.equal((await call("task.replace", { unit, event: recall.event })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
  assert.equal((await call("task.close", { unit, event: recall.event, outcome: "corrected", note: "Repaired by the vendor." })).problem, undefined);
  site.sample = [...site.sample, back];
  assert.equal((await week()).failed, undefined);
  const after = await unitOn(recall.event, unit);
  assert.deepEqual([after.task.key, after.task.outcome, after.task.note], [key, "corrected", "Repaired by the vendor."]);
  site.issues.set(key, saved);
  assert.equal((await call("task.close", { unit, event: recall.event, outcome: "returned", note: "Sent back to the maker." })).problem, undefined);
  site.issues.delete(key);
  const again = await unitOn(recall.event, unit);
  assert.deepEqual([again.task.offerReplace, again.task.promisedReplace], [true, false], "the settled ask isn't shown as pending: a new one can be made");
});

test("a pending comment Jira didn't take stays until it lands; if the answer comes back first, nothing is posted", async () => {
  // A unit the check calls Affected that becomes Look at this unit when its serial is blank on the list.
  const store = recalls(), decided = new Map((await rows("SELECT maker, model, recall, state FROM links WHERE state IN ('confirmed','rejected')")).map((l) => [linkKey(l.maker, l.model, l.recall), l.state]));
  const flips = [];
  for (const t of await rows("SELECT * FROM tasks WHERE outcome IS NULL AND answer = 'yes' ORDER BY event, unit_id")) {
    const asset = site.sample.find((s) => s.id === t.unit_id);
    if (!asset || !site.issues.has(t.issue_key)) continue;
    const row = (await rows("SELECT * FROM units WHERE id = ?", t.unit_id))[0];
    const { answers } = await check([{ ...unitOf(row), serial: "" }], store.recalls.filter((r) => r.event === t.event), textOf, decided, store.recalls);
    if (answers.some((a) => a.answer === "check") && !answers.some((a) => a.answer === "yes")) flips.push({ t, asset, serial: asset.serial });
    if (flips.length === 2) break;
  }
  assert.equal(flips.length, 2, "the sample has two units whose answer a blank serial changes");
  const [back, stays] = flips;
  for (const f of flips) { site.down.add(f.t.issue_key); f.asset.serial = ""; }
  assert.equal((await week()).failed, undefined);
  for (const f of flips) assert.deepEqual(await task(f.t), { answer: "check", answer_was: "yes", comment_state: "pending", comment_problem: "Jira didn't answer" });

  // Jira is still down; one unit's answer comes back to what its request says, the other's stays changed.
  back.asset.serial = back.serial;
  assert.equal((await week()).failed, undefined);
  assert.deepEqual(await task(back.t), { answer: "yes", answer_was: null, comment_state: null, comment_problem: null }, "nothing left to tell");
  assert.deepEqual(await task(stays.t), { answer: "check", answer_was: "yes", comment_state: "pending", comment_problem: "Jira didn't answer" }, "still the change Jira wasn't told");

  for (const f of flips) site.down.delete(f.t.issue_key);
  assert.equal((await week()).failed, undefined);
  assert.equal((site.issues.get(back.t.issue_key).comments ?? []).length, 0, "no comment for a change that came back");
  const said = site.issues.get(stays.t.issue_key).comments.map((c) => c.body.content[0].content[1].text);
  assert.equal(said.length, 1);
  assert.match(said[0], /now says "Look at this unit" for this unit, where before it said "Affected"/, "was: the last answer Jira was told");
  assert.equal((await task(stays.t)).comment_state, "added");
  stays.asset.serial = stays.serial;
});
