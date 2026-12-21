// The weekly check pays Atlassian's AI only for new recalls that name a model on the hospital's list; with no budget
// left, or no ledger, it calls no model and the units go to a person, with no provider key anywhere.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { fake } = await import("../ui/dev/forge/llm.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const { rows } = await import("../src/app/db.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};

// Two lines the FDA posts this week, each with lots and serials code can't read: one names the sample's Draeger
// Atlan A350, the other a product the hospital doesn't own.
const CODE = "All serial numbers manufactured before March 2026 with software version 2.0 or lower.";
const posted = (number, event, firm, product) => ({ product_res_number: number, res_event_number: event, event_date_posted: new Date().toISOString().slice(0, 10), event_date_initiated: "2026-11-30", recalling_firm: firm, product_description: product, reason_for_recall: "Example.", code_info: CODE, cfres_id: "1", action: "Contact the maker." });
const WEEK = [posted("Z-9101-2026", "99101", "Draeger, Inc.", "Atlan A350 anesthesia workstation. Model Number: 8211500."), posted("Z-9102-2026", "99102", "Example Ortho Inc.", "Example knee implant, model EK-9")];
const fda = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.fda.gov/")) return fda(url, options);
  if (String(url).includes("/device/recall.json")) return Response.json({ meta: { results: { total: WEEK.length } }, results: WEEK });
  return new Response("{}", { status: 404 });
};
const READING = '{"products":[{"models":["Atlan A350"],"all":true,"ids":[],"ranges":[],"condition":"manufactured before March 2026 with software version 2.0 or lower"}]}';
fake.answer = async (prompt) => ({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: READING } }], usage: { input_tokens: prompt.messages[0].content.length, output_tokens: 200 } });
const week = async () => {
  await call("week.run");
  const done = await settled();
  assert.equal(done.failed, undefined);
  return (await call("results")).week;
};

test("a replacement check in progress cannot be accepted as a weekly check", async (t) => {
  const { Queue } = await import("../ui/dev/forge/events.js");
  const push = t.mock.method(Queue.prototype, "push", async () => {});
  const running = { kind: "check", step: "Waiting to start", started: new Date().toISOString() };
  await kvs.set("run", running);
  t.after(() => kvs.delete("run"));
  assert.deepEqual(await call("week.run"), {
    busy: true, kind: "check", problem: "Another check is already running. Wait for it to finish before starting a weekly check.",
  });
  assert.equal(push.mock.callCount(), 0);
  assert.deepEqual(await call("run.status"), running);
});

test("the sample loads", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);
});

test("with the site's AI budget spent, no model is called, and the units of the recall naming their model go to a person", async () => {
  await kvs.set("ai", { usd: 2, read: 0, asked: 0, stopped: false });
  fake.calls = 0;
  const said = await week();
  assert.equal(fake.calls, 0);
  assert.deepEqual([said.lines, said.hard, said.mine, said.read], [2, 2, 1, 0]);
  const answers = await rows("SELECT answer FROM answers WHERE recall = 'Z-9101-2026'");
  assert.ok(answers.length > 0 && answers.every((a) => a.answer === "check"));
  assert.equal((await rows("SELECT * FROM answers WHERE recall = 'Z-9102-2026'")).length, 0);
});

test("with no ledger to hold the spending against, no model is called either", async () => {
  const { ledger } = await import("../ui/dev/forge/api.js");
  const standing = ledger.fetch;
  ledger.fetch = () => Promise.reject(new Error("no network"));
  await kvs.delete("ai");
  fake.calls = 0;
  try {
    const said = await week();
    assert.equal(fake.calls, 0);
    assert.deepEqual([said.mine, said.read], [1, 0]);
    assert.equal((await kvs.get("ai")).ledger, "unreachable");
  } finally {
    ledger.fetch = standing;
  }
});

test("with budget, the AI reads only the recall that names a model on the list, and never the other", async () => {
  await kvs.delete("ai");
  fake.calls = 0;
  const said = await week();
  assert.equal(fake.calls, 1);
  assert.deepEqual([said.hard, said.mine, said.read], [2, 1, 1]);
  assert.equal((await kvs.get("ai")).read, 1);
  const [line] = await rows("SELECT line FROM added WHERE number = 'Z-9102-2026'");
  assert.equal(JSON.parse(line.line).read, false);
  fake.calls = 0;
  const again = await week();
  assert.equal(fake.calls, 0, "a recall read once isn't paid for again");
  assert.deepEqual([again.hard, again.mine], [1, 0]);
});
