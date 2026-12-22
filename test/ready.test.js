import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { handler } = await import("../src/index.js");
const { site, ownUnits } = await import("../ui/dev/forge/site.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const { put, ready, rows, run } = await import("../src/app/db.js");
const forget = async () => { await ready(); for (const table of ["kept_tasks", "kept_closed", "kept_links"]) await run(`DELETE FROM ${table}`); };
const { line } = await import("../src/recalls/line.js");
const { brief, recalls } = await import("../src/app/recalls.js");
const { runCheck } = await import("../src/app/run.js");
const call = (name, payload = {}) => handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const run = await call("run.status");
    if (run?.done || run?.failed) return run;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const loadSample = async () => {
  for (const step of ["list", "project", "start"]) assert.equal((await call("sample.step", { step })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
};
const useOwn = async () => {
  const [list] = await call("own.lists"), [type] = await call("own.types", { schemaId: list.id }), fields = await call("own.fields", { typeId: type.id });
  const field = (name) => fields.find((f) => f.name === name).id, [project] = await call("own.projects");
  assert.equal((await call("own.use", { schema: list, type, fields: { serial: field("Serial No."), model: field("Model name"), maker: field("Manufacturer"), where: field("Ward") }, project })).problem, undefined);
  assert.equal((await settled()).failed, undefined);
};
const closeOne = async () => {
  const recall = (await call("recalls.mine")).find((r) => r.open > 0);
  const page = await call("recall.page", { event: recall.event });
  for (const u of page.units.filter((u) => u.task && !u.task.outcome)) assert.equal((await call("task.close", { unit: u.unit.id, event: recall.event, outcome: "removed", note: "Tagged out of service." })).problem, undefined);
  const closed = await call("recall.close", { event: recall.event });
  assert.equal(closed.problem, undefined);
  return closed;
};

test("only a Jira admin can look up an exact asset tag on the current list", async () => {
  const search = (words) => call("recalls.search", { words, admin: true });
  const before = await search("BME-20001");
  await loadSample();
  try {
    const admin = await search("BME-20001");
    site.admin = false;
    assert.deepEqual(await search("BME-20001"), before, "the public answer reveals nothing about a loaded unit");
    assert.equal((await search("ASSH-0234")).bySerial[0].hits[0].number, "Z-2207-2026", "public serial search stays open");
    site.admin = true;
    assert.deepEqual(admin.assetSerials, [{ serial: "ASSH-0234", model: "Atlan A350" }]);
    const [{ serial, model }] = (await search("BME-20367")).assetSerials;
    assert.ok((await search(`${model} ${serial}`)).recalls.some((r) => r.number === "Z-1646-2026"), "a unit under a recall that lists no serials still leads to it");
    assert.deepEqual((await search(" bme-20001 ")).assetSerials, admin.assetSerials);
    assert.equal((await search("BME-2000")).assetSerials, undefined);
    await run("UPDATE units SET tag = serial WHERE tag = ?", "BME-20001");
    const same = await search("ASSH-0234");
    assert.equal(same.assetSerials, undefined, "a serial used as its own tag must not prompt the same search again");
    assert.equal(same.bySerial[0].hits[0].answer, "yes");
  } finally {
    site.admin = true;
    await call("setup.remove");
  }
  assert.deepEqual(await search("BME-20001"), before);
});

test("only a Jira admin confirms a model name, takes one back, runs or loads, sees how a run went, or closes a recall's record", async () => {
  await loadSample();
  const panda = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2358-2026" };
  const tasks = site.issues.size, run = await call("run.status");
  site.admin = false;
  try {
    assert.match((await call("links.decide", { link: panda, yes: true })).problem, /Jira admin/);
    assert.equal(site.issues.size, tasks);
    assert.match((await call("week.run")).problem, /Jira admin/);
    assert.match((await call("run.status")).problem, /only to Jira admins/, "how a run went says what the hospital holds");
    assert.match((await call("sample.step", { step: "start" })).problem, /Jira admin/);
    site.admin = true;
    assert.deepEqual(await call("run.status"), run);
    assert.equal((await call("links.decide", { link: panda, yes: true })).problem, undefined);
    const recall = (await call("recalls.mine")).find((r) => r.open > 0);
    const page = await call("recall.page", { event: recall.event });
    for (const u of page.units.filter((u) => u.task && !u.task.outcome)) await call("task.close", { unit: u.unit.id, event: recall.event, outcome: "removed" });
    site.admin = false;
    assert.match((await call("links.undo", panda)).problem, /Jira admin/);
    assert.match((await call("recall.close", { event: recall.event })).problem, /Jira admin/);
    assert.equal((await rows("SELECT * FROM closed WHERE event = ?", recall.event)).length, 0);
  } finally {
    site.admin = true;
  }
  await call("setup.remove");
});

test("stopping a hospital's own list keeps each closed recall's record, and removing the sample keeps the sample's too, labelled", async () => {
  await useOwn();
  const closed = await closeOne();
  await call("setup.remove");
  const kept = await call("records");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].event, closed.event);
  const record = await call("record", { event: kept[0].event, at: kept[0].at });
  assert.equal(record.closed.closed_by, "Dana Whitfield");
  assert.deepEqual(record.units.filter((u) => u.task).map((u) => u.task.outcome), closed.units.filter((u) => u.task).map(() => "removed"));
  assert.ok(record.units.filter((u) => u.task).every((u) => u.task.note === "Tagged out of service."));

  await loadSample();
  const onSample = await closeOne();
  assert.equal((await call("records")).length, 2);
  await call("setup.remove");
  const left = await call("records");
  assert.deepEqual(left.map((r) => [r.event, r.sample, r.list]).sort(), [[closed.event, false, "Clinical engineering"], [onSample.event, true, "Sample hospital"]].sort());
  const sampled = left.find((r) => r.sample);
  const fromSample = await call("record", { event: sampled.event, at: sampled.at });
  assert.equal(fromSample.sample, true);
  assert.ok(fromSample.units.some((u) => u.task?.outcome === "removed"));
  assert.ok((await call("home")).records >= 2, "the Records page stays in reach with no list checked");
});

test("the weekly check's last run stays known when a list is removed and another checked", async () => {
  await useOwn();
  await kvs.set("week", { at: "2026-11-20T09:00:00.000Z", from: "2026-10-06", to: "2026-11-20", lines: 0, events: 0, classed: 54, moved: 0, hard: 0, earlier: 0, read: 0, named: 0, opened: 0 });
  await call("setup.remove");
  await useOwn();
  const { week } = await call("results");
  assert.equal(week.at, "2026-11-20T09:00:00.000Z");
  assert.equal(week.classed, 54);
  assert.equal(week.named, undefined);
  assert.equal(week.opened, undefined);
  await call("setup.remove");
});

test("the start page and the result page give the same dates once a weekly check has run", async () => {
  await useOwn();
  await kvs.set("week", { at: "2026-11-27T09:00:00.000Z", from: "2026-10-06", to: "2026-11-27", lines: 0, events: 0, classed: 0, moved: 0, hard: 0, earlier: 0, read: 0, named: 0, opened: 0 });
  const home = await call("home"), result = await call("results");
  assert.equal(home.to, "2026-11-27");
  assert.deepEqual([result.from, result.to], [home.from, home.to]);
  await call("setup.remove");
});

test("Check a serial counts distinct nonblank serials and refuses the whole batch when an affected serial is 21st", async () => {
  const ask = (serials) => call("catch.ask", { number: "Z-2207-2026", model: "Atlan A350", serials });
  const first = Array.from({ length: 20 }, (_, n) => "TEST" + n);
  const affected = "ASSH-0234";
  const allowed = await ask(["  ", " TEST0 ", ...first.slice(0, 19), affected]);
  assert.deepEqual(allowed.answers.map((a) => a.serial), [...first.slice(0, 19), affected]);
  assert.equal(allowed.answers.at(-1).answer, "yes");
  const refused = await ask([...first, affected]);
  assert.equal(refused.problem, "Check up to 20 serials at a time. You entered 21 — split them into batches so none is skipped.");
  assert.equal(refused.answers, undefined);
});

test("a short product description never breaks a word or presents part of a UDI as a whole identifier", () => {
  const shown = (product) => brief({ product }).product;
  const label = "Device ".repeat(29) + "UDI-DI code:";
  assert.equal(shown(label + " 05060169991234"), label + "…");
  assert.equal(shown("Pump\n  " + "X".repeat(215)), "Pump " + "X".repeat(215));
  assert.equal(shown("A".repeat(219) + " B"), "A".repeat(219) + "…");
  assert.equal(shown("A".repeat(221)), "…");
});

test("Check a serial and its search find a recall the weekly check brought, with or without a list", async () => {
  await useOwn();
  const code = "Model EP-1\nSerial numbers: EP1001, EP1002";
  const made = line({ product_res_number: "Z-9001-2026", res_event_number: "99901", event_date_posted: "2026-12-01", recalling_firm: "Example Medical", product_description: "Example Pump, model EP-1", reason_for_recall: "Example.", code_info: code }, null, { hard: false, read: false });
  await put("added_text", ["number", "part", "body"], [[made.number, 0, JSON.stringify({ code, action: "" })]], 1);
  await put("added", ["number", "event", "line"], [[made.number, made.event, JSON.stringify(made)]]);
  await call("setup.remove");

  assert.equal((await call("recalls.search", { words: "Z-9001" })).total, 1);
  assert.equal((await call("recalls.form", { number: "Z-9001-2026" })).number, "Z-9001-2026");
  const asked = await call("catch.ask", { number: "Z-9001-2026", model: "EP-1", serials: ["EP1001", "EP1003"] });
  assert.deepEqual(asked.answers.map((a) => a.answer), ["yes", "no"]);
});

test("a recall whose units all went back to waiting can't be closed into an empty record", async () => {
  await loadSample();
  const panda = { maker: "GE Healthcare", model: "Panda iRes", recall: "Z-2358-2026" };
  await call("links.decide", { link: panda, yes: true });
  await call("links.undo", panda);
  assert.ok((await call("recall.close", { event: "99036" })).problem);
  assert.equal((await rows("SELECT * FROM closed WHERE event = ?", "99036")).length, 0);
  assert.ok(Array.isArray(await call("records")));
  await call("setup.remove");
});

test("checking a hospital's own list again after stopping it opens no task twice, and keeps what was done", async () => {
  await forget();
  await useOwn();
  const opened = site.issues.size;
  const closed = await closeOne();
  await call("setup.remove");
  await useOwn();
  assert.equal(site.issues.size, opened);
  const page = await call("recall.page", { event: closed.event });
  assert.ok(page.units.some((u) => u.task));
  assert.ok(page.units.filter((u) => u.task).every((u) => u.task.outcome === "removed"));
  await call("setup.remove");
});

test("a unit added to the list while it was stopped opens its closed recall again", async () => {
  await forget();
  await useOwn();
  const closed = await closeOne(), [first] = closed.units.filter((u) => u.task);
  await call("setup.remove");
  site.added = [{ ...ownUnits().find((u) => u.id === first.unit.id), id: "own-added", key: "CE-900", tag: "BME-90000" }];
  await useOwn();
  const page = await call("recall.page", { event: closed.event });
  assert.equal(page.closed, null);
  assert.ok(page.units.some((u) => u.unit.id === "own-added" && u.task && !u.task.outcome));
  site.added = [];
  await call("setup.remove");
});

const closeAll = async (event) => {
  for (const u of (await call("recall.page", { event })).units.filter((u) => u.task && !u.task.outcome)) assert.equal((await call("task.close", { unit: u.unit.id, event, outcome: "removed" })).problem, undefined);
  return call("recall.close", { event });
};

const oneClosedUnit = async (t) => {
  await forget();
  const [unit, ...others] = ownUnits();
  site.gone = new Set(others.map((u) => u.id));
  t.after(async () => {
    site.gone.clear();
    site.added = [];
    await call("setup.remove");
  });
  await useOwn();
  const [{ event }] = await call("recalls.mine");
  const task = { event, unit: unit.id, outcome: "removed" };
  const before = await call("task.close", { ...task, note: "before closing" });
  assert.deepEqual(before.holds, []);
  const closed = await call("recall.close", { event });
  assert.ok(closed.closed);
  const original = { event, at: closed.closed.closed_at };
  const record = await call("record", original);
  assert.equal(record.units[0].task.note, "before closing");
  return { unit, task, closed, original, record };
};

test("a closed recall offers the same saved record as Records even after the serial changes in Assets", async (t) => {
  const { unit, closed, original, record } = await oneClosedUnit(t);
  site.gone.add(unit.id);
  site.added = [{ ...unit, serial: "TEST-CHANGED-1001" }];
  await runCheck(async () => {});
  const page = await call("recall.page", { event: original.event });
  assert.equal(page.units[0].answer, "no");
  assert.equal(record.units[0].answer, "yes");
  assert.equal(record.units[0].unit.serial, unit.serial);
  assert.equal(page.savedRecord?.units[0].unit.serial, unit.serial);
  assert.equal(page.closed.at, original.at);
  assert.deepEqual(page.savedRecord, record);
  assert.deepEqual(closed.savedRecord, record);
  assert.deepEqual(await call("record", original), record);
});

test("recording a reopened task requires an explicit new recall closure and keeps the first record", async (t) => {
  const { task, original, record } = await oneClosedUnit(t);
  const { event } = task;
  site.issues.get(record.units[0].task.key).done = false;
  const reopened = await call("recall.page", { event });
  assert.equal(reopened.reopened, true);
  assert.equal(reopened.closed, null);
  assert.equal(reopened.savedRecord, undefined);
  const changed = await call("task.close", { ...task, note: "after reopening" });
  assert.deepEqual(changed.holds, []);
  assert.equal(changed.closed, null);
  assert.equal((await call("recall.page", { event })).closed, null);
  assert.equal((await call("recalls.mine")).find((r) => r.event === event).closed, null);
  const history = async () => (await call("records")).filter((r) => r.event === event && r.at >= original.at);
  assert.equal((await history()).length, 1);
  const next = await call("recall.close", { event });
  assert.ok(next.closed.at > original.at);
  assert.equal(next.savedRecord.units[0].task.note, "after reopening");
  assert.equal(next.savedRecord.savedRecord, undefined);
  assert.deepEqual(next.savedRecord, await call("record", { event, at: next.closed.at }));
  assert.deepEqual(await call("record", original), record);
  assert.equal((await history()).length, 2);
});

test("a unit taken off the list keeps its task on the recall's page, so the recall can still be closed, and has it again when it returns", async () => {
  await forget();
  await useOwn();
  const recall = (await call("recalls.mine")).find((r) => r.open > 1);
  const [gone] = (await call("recall.page", { event: recall.event })).units.filter((u) => u.task && !u.task.outcome);
  await call("setup.remove");
  site.gone = new Set([gone.unit.id]);
  await useOwn();
  const shown = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === gone.unit.id);
  assert.deepEqual([shown.answer, shown.task.key, shown.unit.serial, shown.unit.tag], ["gone", gone.task.key, gone.unit.serial, gone.unit.tag]);
  assert.equal((await call("recalls.mine")).find((r) => r.event === recall.event).none, 1);
  assert.equal((await closeAll(recall.event)).problem, undefined);
  const [saved] = (await call("records")).filter((r) => r.event === recall.event);
  const kept = (await call("record", { event: saved.event, at: saved.at })).units.find((u) => u.unit.id === gone.unit.id);
  assert.deepEqual([kept.unit.serial, kept.unit.where], [gone.unit.serial, gone.unit.where]);
  const opened = site.issues.size;
  await call("setup.remove");
  site.gone = new Set();
  await useOwn();
  const back = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === gone.unit.id);
  assert.equal(back.task.key, gone.task.key);
  assert.equal(site.issues.size, opened);
  await call("setup.remove");
});

test("a unit whose model changed in Assets, or whose model name was taken back, keeps its task on the recall's page", async () => {
  await forget();
  await useOwn();
  const [asked] = (await call("links")).links, link = { maker: asked.maker, model: asked.model, recall: asked.recall.number };
  await call("links.decide", { link, yes: true });
  const event = asked.recall.event, open = (await call("recall.page", { event })).units.filter((u) => u.task && !u.task.outcome);
  const exact = (await call("recalls.mine")).find((r) => r.open > 0 && r.event !== event);
  const [moved] = (await call("recall.page", { event: exact.event })).units.filter((u) => u.task && !u.task.outcome);
  await call("setup.remove");
  site.gone = new Set([moved.unit.id]);
  site.added = [{ ...ownUnits().find((u) => u.id === moved.unit.id), maker: "Another maker", model: "Another model" }];
  await useOwn();
  await call("links.undo", link);
  const shown = (await call("recall.page", { event: exact.event })).units.find((u) => u.unit.id === moved.unit.id);
  assert.deepEqual([shown.answer, shown.task.key], ["none", moved.task.key]);
  assert.equal((await closeAll(exact.event)).problem, undefined);
  const left = (await call("recall.page", { event }))?.units.filter((u) => u.task && !u.task.outcome) ?? [];
  assert.ok(left.every((u) => open.some((o) => o.task.key === u.task.key)));
  if (left.length) assert.equal((await closeAll(event)).problem, undefined);
  site.gone = new Set();
  site.added = [];
  await call("setup.remove");
});

test("a recall left with only tasks the check no longer answers for still shows under what to do first", async () => {
  await forget();
  await useOwn();
  const recall = (await call("recalls.mine")).find((r) => r.open > 0);
  const units = (await call("recall.page", { event: recall.event })).units.filter((u) => u.task);
  await call("setup.remove");
  site.gone = new Set(units.map((u) => u.unit.id));
  await useOwn();
  const { first } = await call("results");
  assert.ok(first.list.some((e) => e.event === recall.event && e.units.length === units.filter((u) => !u.task.outcome).length));
  site.gone = new Set();
  await call("setup.remove");
});

test("a unit with an open task whose serial is now clear of the recall is still one to deal with", async () => {
  await forget();
  await useOwn();
  const recall = (await call("recalls.mine")).find((r) => r.open > 0);
  const [one] = (await call("recall.page", { event: recall.event })).units.filter((u) => u.task && !u.task.outcome && u.answer === "yes");
  await call("setup.remove");
  site.gone = new Set([one.unit.id]);
  site.added = [{ ...ownUnits().find((u) => u.id === one.unit.id), serial: "NOT-ON-ANY-LIST-1" }];
  await useOwn();
  const row = (await call("recall.page", { event: recall.event })).units.find((u) => u.unit.id === one.unit.id);
  assert.deepEqual([row.answer, row.task.key, row.task.outcome], ["no", one.task.key, null]);
  const { first } = await call("results");
  assert.ok(first.list.find((e) => e.event === recall.event).units.some((u) => u.unit.id === one.unit.id));
  site.gone = new Set();
  site.added = [];
  await call("setup.remove");
});

test("a recall classed Class I while its list was stopped moves that list's open tasks when it is checked again", async () => {
  await forget();
  await useOwn();
  const recall = (await call("recalls.mine")).find((r) => r.open > 0 && r.class !== "I");
  const [task] = await rows("SELECT recall, due FROM tasks WHERE event = ? AND outcome IS NULL", recall.event);
  await call("setup.remove");
  const was = recalls().get(task.recall).class;
  await put("classes", ["number", "class"], [[task.recall, "I"]]);
  try {
    await useOwn();
    const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const [now] = await rows("SELECT due FROM tasks WHERE event = ? AND recall = ? AND outcome IS NULL", recall.event, task.recall);
    assert.ok(task.due > week);
    assert.equal(now.due, week);
  } finally {
    await run("DELETE FROM classes WHERE number = ?", task.recall);
    recalls().get(task.recall).class = was;
    await call("setup.remove");
  }
});

test("a service project where the admin can't add the app's request type says so, and nothing starts", async () => {
  const [list] = await call("own.lists"), [type] = await call("own.types", { schemaId: list.id }), fields = await call("own.fields", { typeId: type.id });
  const field = (name) => fields.find((f) => f.name === name).id, [project] = await call("own.projects");
  site.locked = new Set([project.key]);
  try {
    const said = await call("own.use", { schema: list, type, fields: { serial: field("Serial No."), model: field("Model name"), maker: field("Manufacturer") }, project });
    assert.ok(said.problem && !/Only a Jira admin/.test(said.problem));
    assert.equal(await kvs.get("setup"), undefined);
  } finally {
    site.locked = new Set();
  }
});

test("checking a hospital's own list again keeps the model names a person confirmed", async () => {
  await forget();
  await useOwn();
  const [asked] = (await call("links")).links, link = { maker: asked.maker, model: asked.model, recall: asked.recall.number };
  assert.equal((await call("links.decide", { link, yes: true })).problem, undefined);
  const opened = site.issues.size;
  await call("setup.remove");
  await useOwn();
  const again = (await call("links")).links.find((l) => l.maker === link.maker && l.model === link.model && l.recall.number === link.recall);
  assert.equal(again.state, "confirmed");
  assert.equal(site.issues.size, opened);
  await call("setup.remove");
});
