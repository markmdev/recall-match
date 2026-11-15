// What "remove" may delete: the sample's own list and project, and never a hospital's.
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

test("removing a hospital's own list forgets it and deletes nothing of theirs", async () => {
  const [list] = await call("own.lists"), [type] = await call("own.types", { schemaId: list.id }), fields = await call("own.fields", { typeId: type.id });
  const field = (name) => fields.find((f) => f.name === name).id, [project] = await call("own.projects");
  const used = await call("own.use", { schema: list, type, fields: { serial: field("Serial No."), model: field("Model name"), maker: field("Manufacturer"), where: field("Ward") }, project });
  assert.equal(used.problem, undefined);
  const run = await settled();
  assert.equal(run.failed, undefined);
  assert.ok(run.result.units > 0);
  const tasks = site.issues.size;
  assert.ok(tasks > 0, "the own list has units a recall names");

  assert.equal((await call("setup.remove")).problem, undefined);
  assert.deepEqual(site.removed, []);
  assert.equal(site.issues.size, tasks);
  assert.equal((await call("home")).setup, null);
});

test("removing the sample deletes the list and the project the app made for it", async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
  await call("setup.remove");
  assert.deepEqual(site.removed.sort(), ["list sample", "project RMD"]);
});
