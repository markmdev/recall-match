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
const open = () => [...site.issues].filter(([, t]) => !t.done).map(([key]) => key);

test("taking back a confirmed model name closes only the tasks it opened, and never touches an exact one", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  await settled();
  const before = open();
  const panda = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2358-2026" };
  const { opened } = await call("links.decide", { link: panda, yes: true });
  assert.equal(opened.length, 4);

  assert.deepEqual(await call("links.undo", { maker: "Draeger", model: "Atlan A350", recall: "Z-2207-2026" }), { closed: [], left: [] });
  assert.equal(open().length, before.length + 4);

  site.stuck.add(opened[0].key);
  const undone = await call("links.undo", panda);
  assert.deepEqual(undone.left, [opened[0].key]);
  assert.deepEqual(undone.closed.sort(), opened.slice(1).map((t) => t.key).sort());
  assert.deepEqual(open().sort(), [...before, opened[0].key].sort());
  const { links } = await call("links");
  assert.equal(links.find((l) => l.model === "Panda iRes" && l.recall.number === "Z-2358-2026").state, "asked");
  const page = await call("recall.page", { event: "99036" });
  assert.deepEqual(page.units.map((u) => [u.answer, u.task.key]), [["none", opened[0].key]]);
});

test("a take-back cut short by Jira can be run again and finishes", async () => {
  site.stuck.clear();
  const other = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2359-2026" };
  const { opened } = await call("links.decide", { link: other, yes: true });
  assert.ok(opened.length >= 2);
  site.down.add(opened[1].key);
  const failed = await call("links.undo", other);
  assert.ok(failed.problem);
  site.down.clear();
  const again = await call("links.undo", other);
  assert.deepEqual(again.left, []);
  assert.ok(opened.every((t) => site.issues.get(t.key).done));
  const { links } = await call("links");
  assert.equal(links.find((l) => l.model === "Panda iRes" && l.recall.number === "Z-2359-2026").state, "asked");
});
