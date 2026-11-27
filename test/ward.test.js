import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { site } = await import("../ui/dev/forge/site.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const ward = (key) => app.portal.ward({ payload: {}, context: { accountId: "nurse", extension: { request: { key } } } });
const report = (key, words, objects = []) => site.requests.set(key, { words, objects });
const settled = async () => {
  for (;;) {
    const run = await call("run.status");
    if (run?.done || run?.failed) return run;
    await new Promise((done) => setTimeout(done, 50));
  }
};

test("a ward's report of a unit under a Class I recall shows the warning, until its task is closed", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);

  report("HELP-1", "BME-20001 keeps alarming during the case");
  const { units } = await ward("HELP-1");
  assert.equal(units.length, 1);
  assert.equal(units[0].tag, "BME-20001");
  assert.deepEqual(units[0].recalls.map((r) => [r.number, r.class]), [["Z-2207-2026", "I"]]);
  assert.equal(units[0].answer, "yes");

  const page = await call("recall.page", { event: units[0].recalls[0].event });
  const mine = page.units.find((u) => u.unit.tag === "BME-20001");
  await call("task.close", { unit: mine.unit.id, event: units[0].recalls[0].event, outcome: "corrected", note: "Motor replaced." });
  assert.deepEqual((await ward("HELP-1")).units, []);
});

test("the unit picked in the request's Assets field counts as named", async () => {
  const unit = site.sample.find((u) => u.tag === "BME-20003");
  report("HELP-2", "Screen goes dark", [unit.id]);
  const { units } = await ward("HELP-2");
  assert.deepEqual(units.map((u) => [u.tag, u.recalls.map((r) => r.number)]), [["BME-20003", ["Z-2207-2026"]]]);
});

test("a unit on no Class I recall, or a tag inside a longer word, shows no warning", async () => {
  const pump = site.sample.find((u) => u.model === "8015");
  report("HELP-3", `${pump.tag} occlusion alarm`);
  assert.deepEqual((await ward("HELP-3")).units, []);
  report("HELP-4", "BME-200011 is fine");
  assert.deepEqual((await ward("HELP-4")).units, []);
});
