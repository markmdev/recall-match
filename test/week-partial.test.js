// A weekly check cut off after Atlassian's AI has read a recall never leaves that recall without its FDA text, and a
// reading it kept is found again on the next start without a second call to the model.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const app = await import("../src/index.js");
const { fake } = await import("../ui/dev/forge/llm.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const sql = (await import("../ui/dev/forge/sql.js")).default;
const { rows } = await import("../src/app/db.js");
const call = (name, payload = {}) => app.handler[name]({ payload, context: { accountId: "dev" } });
const settled = async () => {
  for (;;) {
    const status = await call("run.status");
    if (status?.done || status?.failed) return status;
    await new Promise((done) => setTimeout(done, 50));
  }
};

const CODE = "All serial numbers manufactured before March 2026 with software version 2.0 or lower.";
const WEEK = [{ product_res_number: "Z-9101-2026", res_event_number: "99101", event_date_posted: new Date().toISOString().slice(0, 10), event_date_initiated: "2026-11-30", recalling_firm: "Draeger, Inc.", product_description: "Atlan A350 anesthesia workstation. Model Number: 8211500.", reason_for_recall: "Example.", code_info: CODE, cfres_id: "1", action: "Contact the maker." }];
const fda = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.fda.gov/")) return fda(url, options);
  if (String(url).includes("/device/recall.json")) return Response.json({ meta: { results: { total: WEEK.length } }, results: WEEK });
  return new Response("{}", { status: 404 });
};
const READING = '{"products":[{"models":["Atlan A350"],"all":true,"ids":[],"ranges":[],"condition":"manufactured before March 2026 with software version 2.0 or lower"}]}';

/** After the model answers, the first write that starts with one of these words fails once, as a cut-off call would. */
let armed = null;
fake.answer = async (prompt) => {
  armed = armed === null ? null : armed;
  if (armed?.waiting) armed.waiting = false;
  return { choices: [{ finish_reason: "stop", message: { role: "assistant", content: READING } }], usage: { input_tokens: prompt.messages[0].content.length, output_tokens: 200 } };
};
const prepare = sql.prepare;
sql.prepare = (query) => {
  if (armed && !armed.waiting && armed.starts.some((s) => query.trimStart().startsWith(s))) { armed = null; throw new Error("cut off: " + query.slice(0, 40)); }
  return prepare(query);
};
const cutAfterReading = (...starts) => { armed = { waiting: true, starts }; };
const week = async () => { await call("week.run"); return settled(); };
let cold = 0;
/** The recalls as a new start of the app reads them from what is kept. */
const fromScratch = async () => import("../src/app/recalls.js?start=" + ++cold);

test("the sample loads, and the week's recall comes in unread", async () => {
  for (const step of ["list", "project", "start"]) await call("sample.step", { step });
  assert.equal((await settled()).failed, undefined);
  await kvs.set("ai", { usd: 2, read: 0, asked: 0, stopped: false });
  assert.equal((await week()).failed, undefined);
  assert.ok((await rows("SELECT * FROM added_text WHERE number = 'Z-9101-2026'")).length > 0);
  await kvs.delete("ai");
});

test("a write cut off right after a paid reading leaves the recall's FDA text whole", async () => {
  fake.calls = 0;
  cutAfterReading("INSERT", "REPLACE");
  assert.match((await week()).failed ?? "", /cut off/);
  assert.equal(fake.calls, 1);
  const { textOf, fresh } = await fromScratch();
  await fresh();
  assert.equal((await textOf("Z-9101-2026")).code, CODE);
});

test("a reading kept before the recall was marked read is found on the next start, with no second call to the model", async () => {
  fake.calls = 0;
  cutAfterReading("REPLACE INTO added (");
  assert.match((await week()).failed ?? "", /cut off/);
  assert.equal(fake.calls, 1);
  const { textOf, fresh } = await fromScratch();
  const store = await fresh();
  assert.equal(store.get("Z-9101-2026").read, true);
  const text = await textOf("Z-9101-2026");
  assert.equal(text.code, CODE);
  assert.deepEqual(text.reading.products.map((p) => p.models), [["Atlan A350"]]);
  fake.calls = 0;
  assert.equal((await week()).failed, undefined);
  assert.equal(fake.calls, 0, "the reading isn't bought again");
});

test("an instance that already holds a recall's text takes in a reading another instance kept, before it counts the recall as read", async () => {
  WEEK.push({ ...WEEK[0], product_res_number: "Z-9102-2026", res_event_number: "99102", cfres_id: "2" });
  await kvs.set("ai", { usd: 2, read: 0, asked: 0, stopped: false });
  assert.equal((await week()).failed, undefined);
  await kvs.delete("ai");
  const other = await fromScratch();
  const before = await other.fresh();
  assert.ok(!before.get("Z-9102-2026").read, "unread: the site's allowance was spent");
  assert.equal((await other.textOf("Z-9102-2026")).reading, undefined);
  fake.calls = 0;
  assert.equal((await week()).failed, undefined);
  assert.equal(fake.calls, 1, "this instance bought the reading");
  const after = await other.fresh();
  assert.equal(after.get("Z-9102-2026").read, true);
  const text = await other.textOf("Z-9102-2026");
  assert.deepEqual(text.reading?.products.map((p) => p.models), [["Atlan A350"]], "the text it already held now has the reading");
});
