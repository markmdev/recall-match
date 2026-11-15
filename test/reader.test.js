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
