// A second answer on a model's name, given while the first is still being worked through, is refused: the name keeps
// the first answer, and what it shows matches the tasks it opened.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { handler } = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const call = (name, payload = {}) => handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const run = await call("run.status");
    if (run?.done || run?.failed) return run;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const open = () => [...site.issues].filter(([, t]) => !t.done).length;
const stateOf = async (link) => (await call("links")).links.find((l) => l.maker === link.maker && l.model === link.model && l.recall.number === link.recall).state;

test("the sample loads", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
});

test("Same model, then Not this one before the first is done: the name stays Same model, with its tasks", async () => {
  const giraffe = { maker: "GE Healthcare", model: "Giraffe OmniBed", recall: "Z-2358-2026" };
  const before = open();
  const [same, not] = await Promise.all([call("links.decide", { link: giraffe, yes: true }), call("links.decide", { link: giraffe, yes: false })]);
  assert.equal(same.problem, undefined);
  assert.ok(same.opened.length > 0);
  assert.match(not.problem, /already has an answer/);
  assert.equal(await stateOf(giraffe), "confirmed");
  assert.equal(open(), before + same.opened.length);
});

test("Not this one, then Same model before the first is done: the name stays Not this one, and nothing opens", async () => {
  const panda = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2359-2026" };
  const before = open();
  const [not, same] = await Promise.all([call("links.decide", { link: panda, yes: false }), call("links.decide", { link: panda, yes: true })]);
  assert.equal(not.problem, undefined);
  assert.match(same.problem, /already has an answer/);
  assert.equal(await stateOf(panda), "rejected");
  assert.equal(open(), before);
});
