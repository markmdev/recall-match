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

test("a ward's report of a unit whose model a Class I recall names shows that recall's public text, whatever is done with the unit", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);

  report("HELP-1", "BME-20001 keeps alarming during the case");
  const { units } = await ward("HELP-1");
  assert.equal(units.length, 1);
  assert.equal(units[0].named, "BME-20001");
  assert.deepEqual(Object.keys(units[0]).sort(), ["named", "recalls"], "nothing from the equipment list but what the request says");
  assert.deepEqual(units[0].recalls.map((r) => [r.number, r.class]), [["Z-2207-2026", "I"]]);

  const page = await call("recall.page", { event: units[0].recalls[0].event });
  const mine = page.units.find((u) => u.unit.tag === "BME-20001");
  await call("task.close", { unit: mine.unit.id, event: units[0].recalls[0].event, outcome: "corrected", note: "Motor replaced." });
  assert.deepEqual((await ward("HELP-1")).units, units, "a customer can't tell what staff recorded");
});

test("the unit picked in the request's Assets field counts as named", async () => {
  const unit = site.sample.find((u) => u.tag === "BME-20003");
  report("HELP-2", "Screen goes dark", [unit.id]);
  const { units } = await ward("HELP-2");
  assert.deepEqual(units.map((u) => [u.named, u.recalls.map((r) => r.number)]), [[null, ["Z-2207-2026"]]]);
});

test("a unit on no Class I recall, or a tag inside a longer word, shows no warning", async () => {
  const pump = site.sample.find((u) => u.model === "8015");
  report("HELP-3", `${pump.tag} occlusion alarm`);
  assert.deepEqual((await ward("HELP-3")).units, []);
  report("HELP-4", "BME-200011 is fine");
  assert.deepEqual((await ward("HELP-4")).units, []);
});

test("a request naming a unit by its serial shows the serial it wrote, and not the unit's tag or ward", async () => {
  const unit = site.sample.find((u) => u.tag === "BME-20003");
  report("HELP-5", `Pump with serial ${unit.serial} alarming`);
  const [shown] = (await ward("HELP-5")).units;
  assert.equal(shown.named, unit.serial);
  assert.ok(!JSON.stringify(shown).includes(unit.tag) && !JSON.stringify(shown).includes(unit.where));
});

test("the maker's instructions reach the ward whole, once for each recall event", async () => {
  const { notices } = await import("../ui/src/alike.js");
  const read = async (tag) => {
    report("HELP-" + tag, `${tag} alarming`);
    return notices((await ward("HELP-" + tag)).units[0].recalls);
  };
  const [atlan] = await read("BME-20001");
  assert.match(atlan.action, /only using the device under permanent supervision/);
  const trilogy = await read("BME-20367");
  assert.equal(trilogy.length, 2, "six lines, two events");
  assert.ok(trilogy.some((n) => /non-pneumatic nebulizers/.test(n.action)));
  const strip = await read("BME-20066");
  assert.deepEqual(strip.map((n) => n.devices.flatMap((d) => d.numbers)), [["Z-3128-2026", "Z-3129-2026", "Z-3130-2026", "Z-3131-2026", "Z-3132-2026"]]);
});

test("the day a list was checked is not the day openFDA was last asked", async () => {
  const { kvs } = await import("../ui/dev/forge/kvs.js");
  const { checked, to } = await call("results");
  assert.ok(Date.now() - Date.parse(checked) < 600000, "just checked");
  assert.match(to, /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(checked.slice(0, 10), to);
  const { checked: _, ...older } = await kvs.get("setup");
  await kvs.set("setup", older);
  assert.equal((await call("results")).checked, (await call("run.status")).done, "a list an older version checked has it from its last run");
});
