import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const run = await call("run.status");
    if (run?.done || run?.failed) return run;
    await new Promise((done) => setTimeout(done, 50));
  }
};

test("with no list, Rovo hears that no unit has an answer yet", async () => {
  assert.match((await app.underRecall({})).said, /No equipment list is loaded/);
});

test("Rovo hears which units Class I recalls name, with the recall's line and the task", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);
  const { recalls } = await app.underRecall({});
  const atlan = recalls.find((r) => r.number === "Z-2207-2026");
  assert.equal(atlan.class, "I");
  const unit = atlan.units.find((u) => u.serial === "ASSH-0234");
  assert.equal(unit.answer, "Affected");
  assert.equal(unit.line.marked, "ASSH-0234");
  assert.ok(unit.task.key);
  assert.ok(recalls.every((r) => r.class === "I"));
});

test("Rovo hears whether one serial is on one recall, from the list or from a model it is given", async () => {
  const listed = await app.serialOnRecall({ serial: "ASSH-0234", recall: "Z-2207-2026" });
  assert.equal(listed.units[0].answer, "Affected");
  assert.equal(listed.units[0].ward, "OR 1");
  assert.equal((await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026", model: "PRO+" })).answer, "Affected");
  assert.equal((await app.serialOnRecall({ serial: "A305BP8848", recall: "Z-3264-2026", model: "PRO+" })).answer, "Not affected");
  assert.match((await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026" })).said, /Give the model/);
});
