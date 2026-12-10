// The page counts only the recall documents Atlassian accepted, a refused one goes again until it is accepted, and the
// page says the recalls can be found only once Atlassian's search has indexed one.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { graph } = await import("../ui/dev/forge/graph.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const { sendRecalls } = await import("../src/app/graph.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const take = graph.setObjects;
const sent = [];
graph.setObjects = async (request) => { sent.push(request.objects.map((o) => o.id)); return take(request); };
let all = 0;

test("connected after the sample loads, every recall naming a model on the list goes in, and one is looked up in Atlassian's index", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);
  await app.connection({ action: "CREATED", connectionId: "test-only" });
  all = (await call("recalls.mine")).length;
  const { graph: shown } = await call("results");
  assert.equal(shown.accepted, all);
  assert.deepEqual([shown.waiting, shown.refused.length, shown.probe.stored, shown.probe.index], [0, 0, true, "INDEXED"]);
  sent.length = 0;
  await sendRecalls();
  assert.deepEqual(sent, [], "nothing changed, nothing sent");
});

test("a document Atlassian refuses isn't counted, is named on the page with why, and goes again next time", async () => {
  const [first] = (await call("recalls.mine")).map((r) => r.event);
  // A recall new to the graph. (One Atlassian accepted before and refuses on an update keeps its older version there.)
  const { [first]: _, ...rest } = (await kvs.get("graph")).sent;
  await kvs.set("graph", { ...(await kvs.get("graph")), sent: rest });
  graph.setObjects = async ({ objects }) => ({ success: true, results: { accepted: [], rejected: objects.map((o) => ({ key: { entityType: "atlassian:document", entityId: { id: o.id } }, errors: [{ key: "description", message: "description is too long" }] })) } });
  await sendRecalls();
  let { graph: shown } = await call("results");
  assert.equal(shown.accepted, all - 1);
  assert.deepEqual(shown.refused.map((r) => r.why), ["description is too long"]);
  assert.match(shown.refused[0].number, /^Z-\d{4}-\d{4}$/);

  sent.length = 0;
  graph.setObjects = async (request) => { sent.push(request.objects.map((o) => o.id)); return take(request); };
  await sendRecalls();
  assert.deepEqual(sent, [["fda-recall-event-" + first]], "only the refused one goes again");
  ({ graph: shown } = await call("results"));
  assert.deepEqual([shown.accepted, shown.refused.length], [all, 0]);
});

test("an answer from Atlassian that confirms nothing counts nothing, and the documents go again", async () => {
  await kvs.set("graph", { ...(await kvs.get("graph")), sent: {} });
  graph.setObjects = async () => ({ success: true });
  await sendRecalls();
  const { graph: shown } = await call("results");
  assert.deepEqual([shown.accepted, shown.waiting, shown.refused.length], [0, 0, all]);
  graph.setObjects = take;
  await sendRecalls();
  assert.equal((await call("results")).graph.accepted, all);
});

test("documents an earlier version sent, tied to the hospital's requests, are deleted first, then sent again without the ties, and then counted", async () => {
  const before = await kvs.get("graph");
  await kvs.set("graph", { at: before.at, sent: Object.fromEntries(Object.keys(before.sent).map((event) => [event, "a hash of a document Atlassian may have refused"])), refused: 1 });
  assert.equal((await call("results")).graph.accepted, 0, "an old hash is no proof of acceptance");
  sent.length = 0;
  const order = [], deleting = graph.deleteObjectsByExternalId;
  graph.deleteObjectsByExternalId = async (request) => { order.push("delete " + request.externalIds.length); return deleting(request); };
  graph.setObjects = async (request) => { order.push("set " + request.objects.length); sent.push(request.objects.map((o) => o.id)); return take(request); };
  await sendRecalls();
  graph.deleteObjectsByExternalId = deleting;
  assert.deepEqual(order, [`delete ${all}`, `set ${all}`]);
  assert.equal(sent.flat().length, all);
  assert.equal((await call("results")).graph.accepted, all);
  sent.length = 0;
  await sendRecalls();
  assert.deepEqual(sent, []);
});

test("until Atlassian's search has indexed a document, the page doesn't say the recalls can be found, and it looks again later", async () => {
  const index = graph.getObjectIndexStatusByExternalId;
  graph.getObjectIndexStatusByExternalId = async ({ externalId }) => ({ success: true, externalId, status: "NOT_INDEXED" });
  await kvs.set("graph", { ...(await kvs.get("graph")), probe: null });
  await sendRecalls();
  let probe = (await call("results")).graph.probe;
  assert.deepEqual([probe.stored, probe.index], [true, "NOT_INDEXED"]);
  graph.getObjectIndexStatusByExternalId = index;
  await kvs.set("graph", { ...(await kvs.get("graph")), probe: { ...probe, at: new Date(Date.now() - 120000).toISOString() } });
  probe = (await call("results")).graph.probe;
  assert.equal(probe.index, "INDEXED");
});
