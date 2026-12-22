// What the app records of a unit agrees with Jira: a task Jira won't close stays open here, a task already closed in
// Jira is recorded as it is, a unit nobody found is not resolved, and a unit Jira refused a request for keeps its
// recall open until the next check opens one.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const { rows, run } = await import("../src/app/db.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const openUnits = async (event) => (await call("recall.page", { event })).units.filter((u) => u.task && !u.task.outcome);
const stored = async (key) => (await rows("SELECT outcome, jira_status, jira_moved, searched_note FROM tasks WHERE issue_key = ?", key))[0];

test("the sample loads", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
});

test("a task Jira can't move to done keeps its unit open here, and the recall can't be closed", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 1);
  const [stuck, ...rest] = await openUnits(recall.event);
  site.stuck.add(stuck.task.key);
  const said = await call("task.close", { unit: stuck.unit.id, event: recall.event, outcome: "removed", note: "Tagged out." });
  assert.match(said.problem, /Nothing was recorded: Jira has no way to move .+ to done from "Waiting for support"/);
  assert.equal(said.key, stuck.task.key);
  assert.equal((await stored(stuck.task.key)).outcome, null);
  for (const u of rest) assert.equal((await call("task.close", { unit: u.unit.id, event: recall.event, outcome: "removed" })).problem, undefined);
  assert.match((await call("recall.close", { event: recall.event })).problem, /1 unit still needs an outcome recorded/);
  assert.equal((await rows("SELECT * FROM closed WHERE event = ?", recall.event)).length, 0);

  // Someone closes it in Jira by hand: the page says so, and what was done is recorded against Jira's own status.
  site.issues.get(stuck.task.key).done = true;
  const row = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === stuck.unit.id);
  assert.deepEqual([row.task.doneInJira, row.task.statusInJira], [true, "Closed"]);
  assert.equal((await call("task.close", { unit: stuck.unit.id, event: recall.event, outcome: "removed", note: "Tagged out." })).problem, undefined);
  assert.deepEqual({ ...(await stored(stuck.task.key)) }, { outcome: "removed", jira_status: "Closed", jira_moved: 0, searched_note: null });
  const closed = await call("recall.close", { event: recall.event });
  assert.equal(closed.problem, undefined);
  const [record] = (await call("records")).filter((r) => r.event === recall.event);
  const kept = (await call("record", { event: record.event, at: record.at })).units.find((u) => u.unit.id === stuck.unit.id);
  assert.deepEqual([kept.task.jira, kept.task.moved], ["Closed", false]);
  site.stuck.clear();
});

test("a unit not found is noted on its open task and keeps the recall open until someone records what became of it", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 1 && !r.closed);
  const [lost, ...rest] = await openUnits(recall.event);
  assert.match((await call("task.notFound", { unit: lost.unit.id, event: recall.event, note: "" })).problem, /Say where you looked/);
  const page = await call("task.notFound", { unit: lost.unit.id, event: recall.event, note: "Not in 4 East or the equipment room." });
  const row = page.units.find((u) => u.unit.id === lost.unit.id);
  assert.equal(row.task.outcome, null);
  assert.equal(row.task.searched.note, "Not in 4 East or the equipment room.");
  assert.equal(site.issues.get(lost.task.key).done, false, "its task stays open in Jira");
  assert.equal(site.issues.get(lost.task.key).notes[0].content[0].text, "Not found yet: ");
  for (const u of rest) await call("task.close", { unit: u.unit.id, event: recall.event, outcome: "corrected" });
  assert.match((await call("recall.close", { event: recall.event })).problem, /1 unit was not found/);
  const mine = (await call("recalls.mine")).find((r) => r.event === recall.event);
  assert.equal(mine.open, 1, "a unit not found counts as open");

  assert.equal((await call("task.close", { unit: lost.unit.id, event: recall.event, outcome: "removed", note: "Found in the basement, tagged out." })).problem, undefined);
  assert.equal((await call("recall.close", { event: recall.event })).problem, undefined);
});

test("a task recorded closed here that is open in Jira holds the recall until Jira agrees", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 0 && !r.closed);
  const units = await openUnits(recall.event);
  // As an earlier version stored it: what was done kept, while Jira never moved the task.
  const [first] = units;
  await run("UPDATE tasks SET outcome = 'removed', closed_by = 'Dana Whitfield', closed_at = '2026-12-01T10:00:00.000Z' WHERE issue_key = ?", first.task.key);
  for (const u of units.slice(1)) await call("task.close", { unit: u.unit.id, event: recall.event, outcome: "removed" });
  const page = await call("recall.page", { event: recall.event });
  assert.deepEqual(page.holds.map((h) => [h.kind, h.keys]), [["open in Jira", [first.task.key]]]);
  assert.match((await call("recall.close", { event: recall.event })).problem, new RegExp(`${first.task.key} is open in Jira`));
  assert.equal((await call("task.close", { unit: first.unit.id, event: recall.event, outcome: "removed" })).problem, undefined);
  assert.equal(site.issues.get(first.task.key).done, true);
  assert.equal((await call("recall.close", { event: recall.event })).problem, undefined);
});

test("a unit Jira refused a request for is counted and shown, holds its recall open, and gets its request on the next check", async () => {
  const panda = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2358-2026" };
  const units = site.sample.filter((u) => u.model === "Panda iRes");
  site.refuse = new Set([units[0].id]);
  const said = await call("links.decide", { link: panda, yes: true });
  assert.equal(said.refused, 1);
  assert.equal(said.opened.length, units.length - 1);
  assert.equal((await call("results")).noRequest, 1);
  const page = await call("recall.page", { event: "99036" });
  assert.equal(page.units.find((u) => u.unit.id === units[0].id).noRequest, true);
  for (const u of page.units.filter((u) => u.task && !u.task.outcome)) await call("task.close", { unit: u.unit.id, event: "99036", outcome: "clear", note: "Its label shows another model." });
  assert.match((await call("recall.close", { event: "99036" })).problem, /1 unit has no request in Jira/);

  // The next check asks Jira again. With Jira still refusing, it finishes saying so, not as a plain success.
  const fda = globalThis.fetch;
  globalThis.fetch = async (url, options) => (String(url).startsWith("https://api.fda.gov/") ? new Response("{}", { status: 404 }) : fda(url, options));
  try {
    await call("week.run");
    const still = await settled();
    assert.equal(still.result.refused, 1);
    assert.match(still.result.why, /answered 400/);
    assert.equal((await call("results")).week.refused, 1);
    site.refuse = new Set();
    await call("week.run");
    assert.equal((await settled()).result.refused, 0);
  } finally {
    globalThis.fetch = fda;
  }
  assert.equal((await call("results")).noRequest, 0);
  const now = (await call("recall.page", { event: "99036" })).units.find((u) => u.unit.id === units[0].id);
  assert.ok(now.task.key);
  assert.equal(now.noRequest, false);
});

test("only a Jira admin records what was done or stops the check; browsing the requests' space isn't enough", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 0 && !r.closed);
  const [unit] = await openUnits(recall.event);
  site.issues.get(unit.task.key).done = true;                // already Done in Jira: nothing in Jira would refuse
  site.browse = true; site.admin = false;
  try {
    assert.match((await call("task.close", { unit: unit.unit.id, event: recall.event, outcome: "removed" })).problem, /only to Jira admins/);
    assert.match((await call("task.notFound", { unit: unit.unit.id, event: recall.event, note: "Looked." })).problem, /only to Jira admins/);
    assert.equal((await stored(unit.task.key)).outcome, null);
    assert.match((await call("setup.remove")).problem, /Only a Jira admin can stop the check on a list/);
  } finally {
    site.browse = true; site.admin = true;
  }
  assert.ok((await call("home")).setup, "the list is still checked");
});
