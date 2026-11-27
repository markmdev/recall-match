// The app pays for every call to Atlassian's model, so it stops itself: what it has used on a site never passes
// its limit, and a recall it could not afford to read goes to a person like any unread one.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { fake } = await import("../ui/dev/forge/llm.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const { LIMIT_USD, readHard, used } = await import("../src/app/reader.js");

const recall = (n) => ({ number: "Z-" + n, desc: "Pump. Model 8100.", code: "Serial numbers: 1001, 1002 and those built before March 2026. " + "x".repeat(20000) });
// The stand-in's answer. With no counts given, it reports the most a call can cost: a token for every character
// sent, and every token of answer it was allowed.
const answers = (inTokens, outTokens) => async (prompt) => ({
  choices: [{ finish_reason: "stop", message: { role: "assistant", content: '{"products":[{"models":["8100"],"all":false,"ids":["1001","1002","9999"],"ranges":[],"condition":"built before March 2026"}]}' } }],
  usage: { input_tokens: inTokens ?? prompt.messages[0].content.length, output_tokens: outTokens ?? prompt.max_completion_tokens },
});

test("a reading keeps only the ids that are written in the recall's text", async () => {
  await kvs.delete("ai");
  fake.answer = answers(6000, 200);
  const { reading } = await readHard(recall(1));
  assert.deepEqual(reading.products[0].ids, ["1001", "1002"]);
  assert.equal(reading.products[0].condition, "built before March 2026");
  assert.equal((await used()).read, 1);
});

test("the app stops reading before what it has used could pass its limit", async () => {
  await kvs.delete("ai");
  fake.calls = 0;
  fake.answer = answers();
  let read = 0, refused = 0;
  for (let n = 0; n < 40; n++) (await readHard(recall(n))).asked ? read++ : refused++;
  const spent = await used();
  assert.ok(spent.usd <= LIMIT_USD, `used $${spent.usd}`);
  assert.ok(read > 0 && refused > 0);
  assert.equal(fake.calls, read, "no call is made for a recall it can't afford");
  assert.equal(spent.stopped, true);
});

test("an answer that isn't a reading costs what it cost and gives none", async () => {
  await kvs.delete("ai");
  fake.answer = async () => ({ choices: [{ finish_reason: "length", message: { role: "assistant", content: '{"products":[{"models":["81' } }], usage: { input_tokens: 5000, output_tokens: 12000 } });
  assert.deepEqual(await readHard(recall(1)), { asked: true, reading: null });
  assert.ok((await used()).usd > 0);
});

const { ledger } = await import("../ui/dev/forge/api.js");
const LEDGER = "https://recall-match-ledger.markmorgan-dev.workers.dev";
const mac = (path, body) => ledger.fetch(LEDGER + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer this Mac's key, stood in" }, body: body && JSON.stringify(body) }).then((r) => r.json());

test("every site's readings together stop before $19, though each site is under its own limit", async () => {
  const { usd, start } = await mac("/total");
  await mac("/start", { usd: 18.7 - (usd - start) });
  fake.calls = 0;
  fake.answer = answers();
  await kvs.delete("ai");
  assert.equal((await readHard(recall(1))).asked, true);
  await kvs.delete("ai");
  assert.deepEqual(await readHard(recall(2)), { asked: false, reading: null });
  assert.equal(fake.calls, 1, "the second site makes no call");
  assert.equal((await used()).ledger, "budget");
  assert.ok((await mac("/total")).usd <= 19);
  await mac("/start", { usd: 0 });
});

test("a ledger that can't be reached means no call", async () => {
  const standing = ledger.fetch;
  ledger.fetch = () => Promise.reject(new Error("no network"));
  fake.calls = 0;
  fake.answer = answers();
  await kvs.delete("ai");
  assert.deepEqual(await readHard(recall(3)), { asked: false, reading: null });
  assert.equal(fake.calls, 0);
  assert.equal((await used()).ledger, "unreachable");
  ledger.fetch = standing;
});

test("switched off from this Mac, no site calls the model", async () => {
  await mac("/off", {});
  fake.calls = 0;
  await kvs.delete("ai");
  assert.deepEqual(await readHard(recall(4)), { asked: false, reading: null });
  assert.equal(fake.calls, 0);
  assert.equal((await used()).ledger, "off");
  await mac("/on", {});
});

test("a reading is booked on the ledger at what it cost", async () => {
  const before = (await mac("/total")).usd;
  await kvs.delete("ai");
  fake.answer = answers(6000, 200);
  await readHard(recall(5));
  assert.ok(Math.abs((await mac("/total")).usd - before - (6000 * 2 + 200 * 10) / 1e6) < 1e-9);
});
