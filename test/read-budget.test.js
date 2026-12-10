// The paid refresh's budget, run end to end against a stand-in of the Messages API on this machine that answers
// each way the API can: a reading with its usage, a stream cut off or empty, a refusal, usage missing or not whole
// counts, an answer stopped at max_tokens, and usage above the worst case. Nothing is paid and no key is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "../src/matcher/parse.js";
import { request } from "../src/matcher/reading.js";
import { Ledger, MAX_OUT, MODEL, PRICES, reservation, settle } from "../data/budget.js";

const READ = new URL("../data/read.js", import.meta.url).pathname;
const sets = JSON.parse(readFileSync(new URL("../measure/sets.json", import.meta.url), "utf8"));
const hard = sets.flatMap((s) => s.recalls).filter((r) => r.code.length < 3000 && parse(r.code, r.description).flags.length).slice(0, 3);
const worst = hard.map((r) => reservation(request({ code: r.code, desc: r.description }).prompt, MODEL));
const micro = (usd) => Math.round(usd * 1e6);
const tokens = (usd) => Math.round((usd * 1e6) / PRICES[MODEL].output);      // output tokens that cost this much

// What the stand-in answers for each case. Every request is logged with what it asked for, and what the spend file
// said was spent when it came in.
const reading = JSON.stringify({ products: [{ models: ["A"], all: false, ids: [], ranges: [], condition: "" }] });
const stream = (text, stop, usage) => [
  ["message_start", { message: { id: "msg_stand_in", type: "message", role: "assistant", model: MODEL, content: [], usage: { input_tokens: 0, output_tokens: 1 } } }],
  ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }],
  ["content_block_delta", { index: 0, delta: { type: "text_delta", text } }],
  ["content_block_stop", { index: 0 }],
  ["message_delta", { delta: { stop_reason: stop }, usage }],
  ["message_stop", {}],
].map(([type, fields]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`).join("");
const CASES = {
  valid: () => [200, stream(reading, "end_turn", { output_tokens: tokens(0.35) })],
  "cut-off": () => [200, stream(reading, "end_turn", { output_tokens: 10 }).split("event: message_delta")[0]],
  empty: () => [200, ""],
  refused: () => [529, JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })],
  "no-usage": () => [200, stream(reading, "end_turn", undefined).replace(',"usage":{"input_tokens":0,"output_tokens":1}', "")],
  "not-counts": () => [200, stream(reading, "end_turn", { output_tokens: -5 })],
  "max-tokens": () => [200, stream('{"products":[', "max_tokens", { output_tokens: MAX_OUT })],
  "paid-invalid": () => [200, stream("not a reading", "end_turn", { output_tokens: tokens(0.6) })],
  above: () => [200, stream(reading, "end_turn", { output_tokens: tokens(5) })],
};

const PORT = 5307;
let kase = "valid", calls = [], spendFile = null;
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const asked = JSON.parse(body);
  calls.push({ path: req.url, key: req.headers["x-api-key"], model: asked.model, maxTokens: asked.max_tokens, thinking: asked.thinking ?? null, stream: asked.stream, spent: spendFile && existsSync(spendFile) ? JSON.parse(readFileSync(spendFile, "utf8")).spent : 0 });
  const [status, text] = CASES[kase]();
  res.writeHead(status, { "content-type": status === 200 ? "text/event-stream" : "application/json" });
  setTimeout(() => res.end(text), 40);
});
await new Promise((ok, fail) => server.listen(PORT, "127.0.0.1", ok).once("error", fail));
test.after(() => server.close());

function place() {
  const dir = mkdtempSync(join(tmpdir(), "read-budget-"));
  writeFileSync(join(dir, "key"), "stand-in");
  writeFileSync(join(dir, "source.json"), JSON.stringify({ recall: hard.map((r) => ({ product_res_number: r.number, code_info: r.code, product_description: r.description })) }));
  return dir;
}

async function run(dir, which, ...args) {
  kase = which; calls = []; spendFile = join(dir, "spend.json");
  const child = spawn(process.execPath, [READ, "--from", join(dir, "source.json"), "--to", join(dir, "readings"), "--spend", spendFile, ...args], {
    env: { PATH: process.env.PATH, ANTHROPIC_KEY_FILE: join(dir, "key"), ANTHROPIC_BASE_URL: `http://127.0.0.1:${PORT}` },
  });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
  const status = await new Promise((ok) => child.once("close", ok));
  let ledger = null;
  try { ledger = JSON.parse(readFileSync(spendFile, "utf8")); } catch { /* none, or the broken one a test wrote */ }
  const readings = existsSync(join(dir, "readings")) ? (await import("node:fs")).readdirSync(join(dir, "readings")).length : 0;
  return { status, out, calls, ledger, readings, spent: ledger ? micro(ledger.spent) : 0 };
}

test("the fixture has three hard recalls whose worst case is under $1 each and over half of $1", () => {
  assert.equal(hard.length, 3);
  for (const w of worst) assert.ok(w > 500000 && w < 1000000, `worst case ${w}`);
});

test("a reported cost is trusted only when it is a positive number within the worst case", () => {
  assert.deepEqual(settle(0.35, 700000), { charged: 350000, trusted: true });
  for (const bad of [undefined, null, 0, -1, Number.NaN, Infinity, "0.2"]) assert.deepEqual(settle(bad, 700000), { charged: 700000, trusted: false }, String(bad));
  assert.deepEqual(settle(5, 700000), { charged: 5000000, over: true });
});

test("valid readings: one request each, bounded as priced, and what is spent plus every running worst case never passes the budget", async () => {
  const dir = place();
  const r = await run(dir, "valid", "--budget", "2");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.readings, 3);
  assert.equal(r.calls.length, 3, "one Messages request for each reading");
  assert.equal(r.spent, micro(1.05));
  for (const c of r.calls) {
    assert.ok(micro(c.spent) <= micro(2), `a request started with ${c.spent} already held`);
    assert.deepEqual([c.path, c.model, c.maxTokens, c.thinking, c.stream], ["/v1/messages", MODEL, MAX_OUT, null, true]);
    assert.equal(c.key, "stand-in", "the key comes from ANTHROPIC_KEY_FILE");
  }
});

for (const kase of ["cut-off", "empty", "refused", "no-usage", "not-counts"]) {
  test(`${kase}: a request with no whole usage is charged at the worst case, never sent again, and nothing starts that wouldn't fit`, async () => {
    const dir = place();
    const r = await run(dir, kase, "--budget", "1");
    assert.equal(r.calls.length, 1, r.out);
    assert.equal(r.spent, worst[0]);
    assert.ok(r.spent <= micro(1));
    assert.match(r.out, /2 left unread to stay inside the budget/);
    assert.equal(r.ledger.requests[0].state, "done");
  });
}

test("max-tokens: an answer stopped at its bound is charged its usage, fails, and is not continued", async () => {
  const dir = place();
  const r = await run(dir, "max-tokens", "--budget", "1");
  assert.equal(r.calls.length, 1, "no second request continues it");
  assert.equal(r.readings, 0);
  assert.equal(r.spent, MAX_OUT * PRICES[MODEL].output);
  assert.ok(r.spent <= worst[0]);
  assert.match(r.out, /ended with max_tokens/);
});

test("paid-invalid: a cost that came with no usable reading still counts, once", async () => {
  const dir = place();
  const r = await run(dir, "paid-invalid", "--budget", "1");
  assert.equal(r.calls.length, 1);
  assert.equal(r.readings, 0);
  assert.equal(r.spent, micro(0.6));
  assert.equal(r.status, 1);
});

for (const kase of ["above"]) {
  test(`${kase}: a cost above the worst case is charged as reported and stops the run`, async () => {
    const dir = place();
    const r = await run(dir, kase, "--budget", "1");
    assert.equal(r.calls.length, 1);
    assert.equal(r.spent, micro(5));
    assert.equal(r.status, 1);
    assert.match(r.out, /above its worst case/);
    const again = await run(dir, "valid", "--budget", "20");
    assert.equal(again.calls.length, 2, "a later run reads the rest");
    assert.equal(again.spent, micro(5) + 2 * micro(0.35), "and counts the first run's $5");
  });
}

for (const [label, args] of [
  ["no budget", []], ["budget 0", ["--budget", "0"]], ["budget -1", ["--budget", "-1"]], ["budget Infinity", ["--budget", "Infinity"]], ["budget abc", ["--budget", "abc"]],
  ["each 0", ["--budget", "1", "--each", "0"]], ["each -1", ["--budget", "1", "--each", "-1"]], ["each Infinity", ["--budget", "1", "--each", "Infinity"]], ["each NaN", ["--budget", "1", "--each", "x"]],
  ["unpriced model", ["--budget", "1", "--model", "sonnet"]], ["limit 0", ["--budget", "1", "--limit", "0"]],
]) {
  test(`${label} is refused before anything starts`, async () => {
    const dir = place();
    const r = await run(dir, "valid", ...args);
    assert.notEqual(r.status, 0);
    assert.equal(r.calls.length, 0);
    assert.equal(r.ledger, null);
  });
}

test("a request whose worst case is above --each is skipped, not started", async () => {
  const dir = place();
  const r = await run(dir, "valid", "--budget", "5", "--each", "0.5");
  assert.equal(r.calls.length, 0);
  assert.match(r.out, /3 of them could cost more than --each/);
});

test("spend carries across runs: a second run starts with what the first spent, and refuses when one worst case won't fit", async () => {
  const dir = place();
  const first = await run(dir, "paid-invalid", "--budget", "1");
  assert.equal(first.spent, micro(0.6));
  const second = await run(dir, "paid-invalid", "--budget", "1");
  assert.equal(second.status, 1);
  assert.match(second.out, /less than one reading's worst case \(\$0\.\d\d\)\. Nothing was started/);
  assert.equal(second.calls.length, 0, "the second run started nothing");
  assert.equal(second.spent, micro(0.6));
});

test("a run that died mid-request keeps that request's worst case counted", async () => {
  const dir = place();
  writeFileSync(join(dir, "spend.json"), JSON.stringify({ requests: [{ number: "Z-0000-2026", model: MODEL, at: "2026-12-10T00:00:00Z", reserved: 900000, charged: 900000, reported: null, state: "running" }] }));
  const r = await run(dir, "valid", "--budget", "1");
  assert.equal(r.calls.length, 0);
  assert.match(r.out, /1 requests from an earlier run never reported a cost/);
  assert.match(r.out, /Nothing was started/);
});

test("an unreadable spend file or another run's lock stops the run", async () => {
  const dir = place();
  writeFileSync(join(dir, "spend.json"), "{\"requests\": [");
  assert.equal((await run(dir, "valid", "--budget", "5")).calls.length, 0);
  const other = place();
  writeFileSync(join(other, "spend.json.lock"), "");
  const r = await run(other, "valid", "--budget", "5");
  assert.notEqual(r.status, 0);
  assert.equal(r.calls.length, 0);
  assert.match(r.out, /another reading run is spending/);
});

test("a run that read the spend file before another run finished counts that run's spend once it holds the file", () => {
  const path = join(mkdtempSync(join(tmpdir(), "read-budget-")), "spend.json");
  const late = new Ledger(path);                       // starts while nothing is spent yet, and works out what to read
  const first = new Ledger(path);
  first.hold();
  first.finish(first.charge("Z-0001-2026", MODEL, 700000), 0.6);
  first.release();
  late.hold();
  assert.equal(late.spent, micro(0.6), "it sees the other run's $0.60");
  late.finish(late.charge("Z-0002-2026", MODEL, 700000), 0.3);
  late.release();
  assert.deepEqual(new Ledger(path).data.requests.map((r) => r.number), ["Z-0001-2026", "Z-0002-2026"], "and keeps it");
});
