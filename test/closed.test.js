// A closed recall leaves the work: its units leave the headline, and it goes below the open ones.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { handler } = await import("../src/index.js");
const call = (name, payload = {}) => handler[name]({ payload, context: { accountId: "dev" } });

test("closing a Class I recall takes its units off the headline and puts it below the open recalls", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  for (let run; !run?.done; run = await call("run.status")) {
    assert.equal(run?.failed, undefined);
    await new Promise((done) => setTimeout(done, 50));
  }
  const before = await call("results"), first = (await call("recalls.mine")).find((r) => r.class === "I" && r.yes);
  assert.deepEqual(before.first.open, { yes: before.found, check: before.look }, "nothing is dealt with yet");
  assert.ok(before.first.list.some((e) => e.event === before.first.around.event), "the quoted line leads to its recall");

  const { units } = await call("recall.page", { event: first.event });
  const work = units.filter((u) => u.task), affected = work.find((u) => u.answer === "yes");
  const refused = await call("task.close", { unit: affected.unit.id, event: first.event, outcome: "clear", note: " " });
  assert.match(refused.problem, /Say why the recall doesn't apply/);
  for (const u of work) assert.equal((await call("task.close", { unit: u.unit.id, event: first.event, outcome: u === affected ? "clear" : "removed", note: u === affected ? "Its label shows another serial." : "" })).problem, undefined);
  assert.ok((await call("recall.close", { event: first.event })).closed);

  const after = await call("results"), recalls = await call("recalls.mine");
  assert.deepEqual([after.found, after.look], [before.found, before.look]);
  const left = after.first.open.yes + after.first.open.check;
  assert.ok(left < after.found + after.look && left >= after.found + after.look - work.length);
  assert.equal(recalls.at(-1).event, first.event);
  assert.deepEqual(recalls.map((r) => Boolean(r.closed)), recalls.map((r) => r.event === first.event));
});
