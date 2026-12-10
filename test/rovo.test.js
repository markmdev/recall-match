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

test("a unit on two Class I recalls counts once in the sentence", async () => {
  const { said, recalls } = await app.underRecall({});
  const tags = new Set(recalls.flatMap((r) => r.units.map((u) => u.tag)));
  assert.ok(tags.size < recalls.reduce((n, r) => n + r.units.length, 0));
  assert.match(said, new RegExp(`^${tags.size} of your units are on ${recalls.length} Class I recalls\\.`));
});

test("Rovo hears whether one serial is on one recall, from the list or from a model it is given", async () => {
  const listed = await app.serialOnRecall({ serial: "ASSH-0234", recall: "Z-2207-2026" });
  assert.equal(listed.units[0].answer, "Affected");
  assert.equal(listed.units[0].ward, "OR 1");
  assert.ok(listed.units[0].task.key);
  assert.ok(listed.units[0].task.due);
  assert.equal((await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026", model: "PRO+" })).answer, "Affected");
  assert.equal((await app.serialOnRecall({ serial: "A305BP8848", recall: "Z-3264-2026", model: "PRO+" })).answer, "Not affected");
  assert.match((await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026" })).said, /Give the model/);
});

test("Rovo hears that a model name waits for a person, not that the recall doesn't name it", async () => {
  const { units } = await app.serialOnRecall({ serial: "HDJM79991", recall: "Z-2358-2026" });
  assert.equal(units[0].answer, "Waiting for a person to confirm the model name");
});

test("units whose model name waits for a person on a recall of the class asked about are named, not left out", async () => {
  const { said, waiting } = await app.underRecall({});
  const panda = waiting.filter((u) => u.model === "Panda iRes");
  assert.ok(panda.length > 0);
  assert.ok(panda.every((u) => u.recall === "Z-2358-2026" && u.answer === "Waiting for a person to confirm the model name"));
  assert.match(said, new RegExp(`${waiting.length} more units? waits? for a Jira admin`));
});

test("Rovo hears the answer of the recall number it asked about, and another line of the same notice apart", async () => {
  const [unit] = (await app.serialOnRecall({ serial: "ASSH-0234", recall: "Z-2208-2026" })).units;
  assert.notEqual(unit.answer, "Affected");
  assert.equal(unit.alsoOn.recall, "Z-2207-2026");
  assert.equal(unit.alsoOn.answer, "Affected");
  assert.match(unit.alsoOn.line.where, /Z-2207-2026/);
});

test("a serial off the list that another line of the same notice lists goes to a person", async () => {
  const asked = await app.serialOnRecall({ serial: "ASSL-0354", recall: "Z-2207-2026", model: "Atlan A350" });
  assert.equal(asked.answer, "Look at this unit");
  assert.match(asked.line.where, /Z-2208-2026/);
});

test("Rovo checks a serial against a shipped recall before any list was ever checked", async () => {
  const { kvs } = await import("../ui/dev/forge/kvs.js");
  const schema = await kvs.get("schema");
  await kvs.delete("schema");
  try {
    assert.equal((await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026", model: "PRO+" })).answer, "Affected");
  } finally {
    await kvs.set("schema", schema);
  }
});

test("Rovo hears each unit's own recall number and where its line comes from", async () => {
  await call("links.decide", { link: { maker: "Draeger", model: "Atlan 350 XL", recall: "Z-2208-2026" }, yes: true });
  const atlan = (await app.underRecall({})).recalls.find((r) => r.numbers.includes("Z-2208-2026"));
  const unit = atlan.units.find((u) => u.serial === "ASSL-0355");
  assert.equal(unit.recall, "Z-2208-2026");
  assert.match(unit.line.where, /Z-2208-2026/);
});

test("a unit on two lines of one notice, classed differently, shows under each line's class", async () => {
  const { put } = await import("../src/app/db.js");
  await put("units", ["id", "object_key", "tag", "kind", "maker", "model", "serial", "place", "owner"], [["lago", "RMDEV-LAGO", "LAB-0001", "Imaging system", "Spectral Instruments", "Lago X", "LX0231", "Imaging core", "Research"]]);
  await put("answers", ["unit_id", "recall", "event", "answer", "read_by", "quote"], [["lago", "Z-0120-2027", "99631", "yes", "code", null], ["lago", "Z-2939-2026", "99631", "yes", "code", null]]);
  const tagged = async (recallClass) => (await app.underRecall({ recallClass })).recalls.flatMap((r) => r.units).filter((u) => u.tag === "LAB-0001").map((u) => u.recall);
  assert.deepEqual(await tagged("II"), ["Z-2939-2026"]);
  assert.deepEqual(await tagged("NONE"), ["Z-0120-2027"]);
});

test("someone who isn't a Jira admin gets no unit from Rovo or an outside AI client, only the recall's own text, even with the requests' space open to them", async () => {
  const { site } = await import("../ui/dev/forge/site.js");
  site.admin = false;
  site.browse = true;
  try {
    const under = await app.underRecall({});
    assert.match(under.said, /only to Jira admins/);
    assert.equal(under.recalls, undefined);
    const listed = await app.serialOnRecall({ serial: "ASSH-0234", recall: "Z-2207-2026" });
    assert.equal(listed.units, undefined);
    assert.match(listed.said, /only to Jira admins/);
    const typed = await app.serialOnRecall({ serial: "A305BP8847", recall: "Z-3264-2026", model: "PRO+" });
    assert.equal(typed.answer, "Affected");
    assert.equal(typed.units, undefined);
    assert.match((await call("results")).problem, /only to Jira admins/);
    site.admin = true;
    assert.ok((await app.underRecall({})).recalls.length > 0, "a Jira admin sees them");
  } finally {
    site.admin = true;
    site.browse = true;
  }
});
