// Who sees the hospital's units, when a recall counts as closed, what "Not found yet" does to a request Jira holds as
// done, and what the Teamwork Graph keeps until Atlassian confirms it deleted it.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const { graph } = await import("../ui/dev/forge/graph.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const sql = (await import("../ui/dev/forge/sql.js")).default;
const { rows } = await import("../src/app/db.js");
const { underRecall, serialOnRecall } = await import("../src/app/rovo.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const ward = (key) => app.portal.ward({ payload: {}, context: { accountId: "nurse", extension: { request: { key } } } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const openUnits = async (event) => (await call("recall.page", { event })).units.filter((u) => u.task && !u.task.outcome);
const closeAll = async (event) => { for (const u of await openUnits(event)) assert.equal((await call("task.close", { unit: u.unit.id, event, outcome: "removed", note: "Tagged out." })).problem, undefined); };
/** Makes the next statement that starts with these words fail once, as an interrupted call would. */
const failOnce = (start) => {
  const prepare = sql.prepare;
  sql.prepare = (query) => {
    if (!query.trimStart().startsWith(start)) return prepare(query);
    sql.prepare = prepare;
    throw new Error("interrupted: " + start);
  };
};

test("the sample loads, with the graph connected", async () => {
  await app.connection({ action: "CREATED", connectionId: "test-only" });
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
});

test("only a Jira admin sees the units, results, records and Assets listings; browsing the space isn't enough", async () => {
  const event = (await call("recalls.mine"))[0].event;
  site.admin = false; site.browse = true;
  try {
    for (const [name, payload] of [["results"], ["links"], ["recalls.mine"], ["recall.page", { event }], ["records"], ["record", { event, at: "x" }], ["own.lists"], ["own.types", { schemaId: "own" }], ["own.fields", { typeId: "pump" }], ["own.projects"]]) {
      assert.match((await call(name, payload ?? {}))?.problem ?? "", /only to Jira admins/, name);
    }
    const home = await call("home");
    assert.deepEqual([home.admin, home.setup, home.run, home.records], [false, { hidden: true }, null, 0]);
    assert.match((await underRecall({ recallClass: "I" })).said, /only to Jira admins/);
    assert.equal((await underRecall({ recallClass: "I" })).recalls, undefined);
    const unit = site.sample.find((u) => u.tag === "BME-20001");
    assert.equal((await serialOnRecall({ serial: unit.serial, recall: "Z-2207-2026" })).units, undefined);
    assert.equal((await call("catch.examples")).length > 0, true, "Try to catch it out stays open");
  } finally {
    site.admin = true;
  }
  assert.equal((await call("home")).admin, true);
});

test("the help center shows the same public recall text for what a request names, whatever was done with the unit", async () => {
  site.requests.set("HELP-1", { words: "BME-20001 keeps alarming during the case", objects: [] });
  const before = await ward("HELP-1");
  assert.deepEqual(before.units.map((u) => Object.keys(u).sort()), [["named", "recalls"]]);
  assert.deepEqual(before.units[0].recalls.map((r) => r.number), ["Z-2207-2026"]);
  assert.ok(before.units[0].recalls.every((r) => !("answer" in r)));
  const event = before.units[0].recalls[0].event;
  await closeAll(event);
  assert.deepEqual(await ward("HELP-1"), before, "an internal disposition changes nothing a customer sees");
});

test("a request deleted in Jira holds its recall open, with a way to repair it", async (t) => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 0 && !r.closed);
  await closeAll(recall.event);
  const [gone] = (await call("recall.page", { event: recall.event })).units.filter((u) => u.task).map((u) => u.task.key);
  const unit = (await call("recall.page", { event: recall.event })).units.find((u) => u.task?.key === gone).unit.id;
  assert.match((await call("task.replace", { unit, event: recall.event })).problem, /is in Jira, so the app keeps it/);
  site.issues.delete(gone);
  const page = await call("recall.page", { event: recall.event });
  assert.deepEqual(page.holds.map((h) => h.kind), ["missing in Jira"]);
  assert.equal(page.units.find((u) => u.unit.id === unit).task.missingInJira, true);
  assert.match((await call("recall.close", { event: recall.event })).problem, new RegExp(`${gone} isn't in Jira`));
  assert.equal((await rows("SELECT * FROM closed WHERE event = ?", recall.event)).length, 0);

  // The repair: the check opens a new request for the unit. Until Jira has opened it, the task keeps the old request
  // and what was recorded on it; when Jira refuses, it still does.
  const before = (await rows("SELECT * FROM tasks WHERE unit_id = ? AND event = ?", unit, recall.event))[0];
  site.refuse.add(unit);
  await call("task.replace", { unit, event: recall.event });
  assert.equal((await settled()).failed, undefined);
  assert.deepEqual({ ...(await rows("SELECT * FROM tasks WHERE unit_id = ? AND event = ?", unit, recall.event))[0] }, { ...before }, "Jira refused: nothing recorded is lost");
  const waiting = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === unit);
  assert.equal(waiting.task.replacing, true);
  assert.deepEqual(waiting.replaced.map((r) => [r.key, r.outcome, r.newKey]), [[gone, "removed", null]]);
  site.refuse.delete(unit);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 404 }));
  await call("week.run");
  assert.equal((await settled()).failed, undefined);
  const now = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === unit), fresh = now.task;
  assert.ok(fresh.key && fresh.key !== gone && site.issues.has(fresh.key) && !fresh.outcome);
  assert.deepEqual(now.replaced.map((r) => [r.key, r.outcome, r.note, r.by, r.newKey]), [[gone, "removed", before.note, before.closed_by, fresh.key]], "the old request and what was recorded on it stay");
  await closeAll(recall.event);
  assert.equal((await call("recall.close", { event: recall.event })).problem, undefined);
});

test("a request reopened in Jira after its recall closed puts the recall back in the work on every page, and its record stays", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.closed);
  const key = (await call("recall.page", { event: recall.event })).units.find((u) => u.task).task.key;
  site.issues.get(key).done = false;
  const listed = (await call("recalls.mine")).find((r) => r.event === recall.event);
  assert.deepEqual([listed.closed, listed.reopened], [null, true]);
  assert.ok((await call("results")).first.list.some((e) => e.event === recall.event), "back in what to do first");
  const page = await call("recall.page", { event: recall.event });
  assert.equal(page.closed, null);
  assert.deepEqual(page.holds.map((h) => h.kind), ["open in Jira"]);
  assert.equal((await call("records")).filter((r) => r.event === recall.event).length, 1, "the record stays as history");
  site.issues.get(key).done = true;
  assert.ok((await call("recalls.mine")).find((r) => r.event === recall.event).closed);
});

test("closing a recall and keeping its record is one step: an interrupted write leaves it closable, and a retry keeps one record", async () => {
  const [a, b, c] = (await call("recalls.mine")).filter((r) => r.open > 0 && !r.closed);
  for (const [recall, start] of [[a, "INSERT INTO closures"], [b, "REPLACE INTO records"], [c, "REPLACE INTO closed"]]) {
    await closeAll(recall.event);
    failOnce(start);
    assert.match((await call("recall.close", { event: recall.event })).problem, /interrupted/);
    assert.equal((await call("recall.page", { event: recall.event })).closed, null, "still closable after " + start);
    assert.equal((await call("recall.close", { event: recall.event })).problem, undefined);
    assert.ok((await call("recall.page", { event: recall.event })).closed);
    assert.equal((await rows("SELECT * FROM records WHERE event = ?", recall.event)).length, 1);
  }
});

test("two presses of Close at once make one record", async () => {
  const [recall] = (await call("recalls.mine")).filter((r) => r.open > 0 && !r.closed);
  await closeAll(recall.event);
  // Both presses read the records before either names its close.
  const prepare = sql.prepare;
  let reads = 0, release;
  const both = new Promise((ok) => { release = ok; });
  sql.prepare = (query) => {
    const statement = prepare(query);
    if (!query.startsWith("SELECT closed_at, closed_by, body FROM records")) return statement;
    const execute = statement.execute;
    statement.execute = async () => { const read = await execute(); if (++reads === 2) release(); await both; return read; };
    return statement;
  };
  try {
    const [one, two] = await Promise.all([call("recall.close", { event: recall.event }), call("recall.close", { event: recall.event })]);
    assert.ok(one.closed && two.closed);
    assert.deepEqual(one.closed, two.closed);
  } finally {
    sql.prepare = prepare;
  }
  assert.equal((await rows("SELECT * FROM records WHERE event = ?", recall.event)).length, 1);
});

test("Not found yet on a request Jira holds as done reopens it there, or says it can't, and never claims it stays open", async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 1 && !r.closed);
  const [one, two] = await openUnits(recall.event);
  site.issues.get(one.task.key).done = true;
  const page = await call("task.notFound", { unit: one.unit.id, event: recall.event, note: "Not on 4 East." });
  assert.equal(page.problem, undefined);
  assert.equal(site.issues.get(one.task.key).done, false, "reopened in Jira");
  assert.match(page.units.find((u) => u.unit.id === one.unit.id).task.searched.reopened, /Waiting for support/);

  site.issues.get(two.task.key).done = true;
  site.noReopen.add(two.task.key);
  const said = await call("task.notFound", { unit: two.unit.id, event: recall.event, note: "Not on 4 East." });
  assert.match(said.problem, new RegExp(`${two.task.key} is done in Jira — reopen it to keep searching`));
  assert.equal((await rows("SELECT searched_note FROM tasks WHERE issue_key = ?", two.task.key))[0].searched_note, null);

  // A search kept from before, on a request Jira holds as done: the recall says follow-up is still needed.
  await rows("UPDATE tasks SET searched_by = 'Dana Whitfield', searched_at = '2026-11-21T10:00:00.000Z', searched_note = 'Gone.' WHERE issue_key = ?", two.task.key);
  const held = (await call("recall.page", { event: recall.event })).holds.find((h) => h.kind === "not found");
  assert.match(held.says, /Done in Jira, follow-up still needed/);
  site.noReopen.clear();
});

test("the graph's documents carry the FDA's record and no link to the hospital's requests", () => {
  assert.ok(graph.objects.size > 0);
  for (const o of graph.objects.values()) {
    assert.equal(o.associations, undefined, o.id);
    assert.ok(!JSON.stringify(o).match(/RMD-\d+/), o.id);
  }
});

test("a delete the graph refuses keeps the documents tracked, says so, and Remove works again", async () => {
  const left = graph.objects.size, deleting = graph.deleteObjectsByExternalId;
  graph.deleteObjectsByExternalId = async () => ({ success: false, error: "graph unavailable" });
  const said = await call("setup.remove");
  assert.match(said.problem ?? "", /Teamwork Graph/);
  assert.equal(Object.keys((await kvs.get("graph")).sent).length, left);
  assert.equal(graph.objects.size, left);
  graph.deleteObjectsByExternalId = deleting;
  assert.deepEqual(await call("setup.remove"), { done: true });
  assert.equal(graph.objects.size, 0);
  assert.equal(await kvs.get("setup"), undefined);
});
