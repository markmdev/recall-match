// The paid refresh's budget, run end to end against a stand-in `claude` on PATH that answers each way Claude Code
// can: a reading with a cost, cut-off or empty output, a crash reporting $0, a cost that is missing, negative, not a
// number or above the worst case, and an error that still says what it cost. Nothing is paid and no key is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "../src/matcher/parse.js";
import { request } from "../src/matcher/reading.js";
import { Ledger, MAX_OUT, MODEL, reservation, settle } from "../data/budget.js";

const READ = new URL("../data/read.js", import.meta.url).pathname;
const sets = JSON.parse(readFileSync(new URL("../measure/sets.json", import.meta.url), "utf8"));
const hard = sets.flatMap((s) => s.recalls).filter((r) => r.code.length < 3000 && parse(r.code, r.description).flags.length).slice(0, 3);
const worst = hard.map((r) => reservation(request({ code: r.code, desc: r.description }).prompt, MODEL));
const micro = (usd) => Math.round(usd * 1e6);

// What the stand-in prints for each case. Every run logs its --max-budget-usd, its output cap, and what the spend
// file said was spent when it started.
const STUB = `#!/usr/bin/env node
const fs = require("node:fs");
let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  const ledger = JSON.parse(fs.readFileSync(process.env.STUB_SPEND, "utf8"));
  fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ cap: args[args.indexOf("--max-budget-usd") + 1], maxOut: process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, spent: ledger.spent, key: process.env.ANTHROPIC_API_KEY === "stand-in" }) + "\\n");
  const reading = JSON.stringify({ products: [{ models: ["A"], all: false, ids: [], ranges: [], condition: "" }] });
  const ok = (extra) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: reading, ...extra });
  const out = {
    valid: ok({ total_cost_usd: 0.35 }),
    malformed: '{"total_cost_usd":',
    empty: "",
    negative: ok({ total_cost_usd: -1 }),
    "not-number": ok({ total_cost_usd: "0.2x" }),
    "no-cost": ok({}),
    "paid-invalid": JSON.stringify({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.6, result: "not a reading" }),
    "crash-zero": JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, total_cost_usd: 0, usage: {}, errors: ["process failure"] }),
    "error-with-cost": JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true, total_cost_usd: 0.5, usage: {} }),
    above: ok({ total_cost_usd: 5 }),
    "budget-crossing-error": JSON.stringify({ type: "result", subtype: "error_max_budget_usd", is_error: true, total_cost_usd: 5, usage: {} }),
  }[process.env.STUB_CASE];
  setTimeout(() => { process.stdout.write(out); }, 40);
});
`;

function place() {
  const dir = mkdtempSync(join(tmpdir(), "read-budget-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "claude"), STUB);
  chmodSync(join(dir, "bin", "claude"), 0o755);
  writeFileSync(join(dir, "key"), "stand-in");
  writeFileSync(join(dir, "source.json"), JSON.stringify({ recall: hard.map((r) => ({ product_res_number: r.number, code_info: r.code, product_description: r.description })) }));
  return dir;
}

function run(dir, kase, ...args) {
  const ran = spawnSync(process.execPath, [READ, "--from", join(dir, "source.json"), "--to", join(dir, "readings"), "--spend", join(dir, "spend.json"), ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, ANTHROPIC_KEY_FILE: join(dir, "key"), STUB_CASE: kase, STUB_LOG: join(dir, "log"), STUB_SPEND: join(dir, "spend.json") },
  });
  const calls = existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  let ledger = null;
  try { ledger = JSON.parse(readFileSync(join(dir, "spend.json"), "utf8")); } catch { /* none, or the broken one a test wrote */ }
  const readings = existsSync(join(dir, "readings")) ? spawnSync("ls", [join(dir, "readings")], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).length : 0;
  return { status: ran.status, out: ran.stdout + ran.stderr, calls, ledger, readings, spent: ledger ? micro(ledger.spent) : 0 };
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

test("valid readings: what is spent plus every running request's worst case never passes the budget", () => {
  const dir = place();
  const r = run(dir, "valid", "--budget", "2");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.readings, 3);
  assert.equal(r.calls.length, 3);
  assert.equal(r.spent, micro(1.05));
  for (const c of r.calls) {
    assert.ok(micro(c.spent) <= micro(2), `a request started with ${c.spent} already held`);
    assert.equal(c.maxOut, String(MAX_OUT));
    assert.ok(c.key, "the key comes from ANTHROPIC_KEY_FILE");
  }
  assert.deepEqual(r.calls.map((c) => micro(Number(c.cap))).sort(), [...worst].sort(), "each request is capped at its own worst case");
});

for (const kase of ["malformed", "empty", "crash-zero", "negative", "not-number", "no-cost"]) {
  test(`${kase}: an untrusted cost is charged at the worst case, and nothing starts that wouldn't fit`, () => {
    const dir = place();
    const r = run(dir, kase, "--budget", "1");
    assert.equal(r.calls.length, 1, r.out);
    assert.equal(r.spent, worst[0]);
    assert.ok(r.spent <= micro(1));
    assert.match(r.out, /2 left unread to stay inside the budget/);
    assert.equal(r.ledger.requests[0].state, "done");
  });
}

test("paid-invalid: a cost that came with no usable reading still counts, once", () => {
  const dir = place();
  const r = run(dir, "paid-invalid", "--budget", "1");
  assert.equal(r.calls.length, 1);
  assert.equal(r.readings, 0);
  assert.equal(r.spent, micro(0.6));
  assert.equal(r.status, 1);
});

test("an error envelope that says what it cost is charged that cost", () => {
  const dir = place();
  const r = run(dir, "error-with-cost", "--budget", "2");
  assert.equal(r.readings, 0);
  assert.equal(r.calls.length, 3, r.out);
  assert.equal(r.spent, micro(1.5));
  assert.match(r.out, /3 failed/);
});

for (const kase of ["above", "budget-crossing-error"]) {
  test(`${kase}: a cost above the worst case is charged as reported and stops the run`, () => {
    const dir = place();
    const r = run(dir, kase, "--budget", "1");
    assert.equal(r.calls.length, 1);
    assert.equal(r.spent, micro(5));
    assert.equal(r.status, 1);
    assert.match(r.out, /above its worst case/);
    const again = run(dir, "valid", "--budget", "20");
    const later = again.calls.length - 1;
    assert.equal(later, kase === "above" ? 2 : 3, "a later run reads the rest");
    assert.equal(again.spent, micro(5) + later * micro(0.35), "and counts the first run's $5");
  });
}

for (const [label, args] of [
  ["no budget", []], ["budget 0", ["--budget", "0"]], ["budget -1", ["--budget", "-1"]], ["budget Infinity", ["--budget", "Infinity"]], ["budget abc", ["--budget", "abc"]],
  ["each 0", ["--budget", "1", "--each", "0"]], ["each -1", ["--budget", "1", "--each", "-1"]], ["each Infinity", ["--budget", "1", "--each", "Infinity"]], ["each NaN", ["--budget", "1", "--each", "x"]],
  ["unpriced model", ["--budget", "1", "--model", "sonnet"]], ["limit 0", ["--budget", "1", "--limit", "0"]],
]) {
  test(`${label} is refused before anything starts`, () => {
    const dir = place();
    const r = run(dir, "valid", ...args);
    assert.notEqual(r.status, 0);
    assert.equal(r.calls.length, 0);
    assert.equal(r.ledger, null);
  });
}

test("a request whose worst case is above --each is skipped, not started", () => {
  const dir = place();
  const r = run(dir, "valid", "--budget", "5", "--each", "0.5");
  assert.equal(r.calls.length, 0);
  assert.match(r.out, /3 of them could cost more than --each/);
});

test("spend carries across runs: a second run starts with what the first spent, and refuses when one worst case won't fit", () => {
  const dir = place();
  const first = run(dir, "paid-invalid", "--budget", "1");
  assert.equal(first.spent, micro(0.6));
  const second = run(dir, "paid-invalid", "--budget", "1");
  assert.equal(second.status, 1);
  assert.match(second.out, /less than one reading's worst case \(\$0\.\d\d\)\. Nothing was started/);
  assert.equal(second.calls.length, 1, "only the first run's request was ever started");
  assert.equal(second.spent, micro(0.6));
});

test("a run that died mid-request keeps that request's worst case counted", () => {
  const dir = place();
  writeFileSync(join(dir, "spend.json"), JSON.stringify({ requests: [{ number: "Z-0000-2026", model: MODEL, at: "2026-12-10T00:00:00Z", reserved: 900000, charged: 900000, reported: null, state: "running" }] }));
  const r = run(dir, "valid", "--budget", "1");
  assert.equal(r.calls.length, 0);
  assert.match(r.out, /1 requests from an earlier run never reported a cost/);
  assert.match(r.out, /Nothing was started/);
});

test("an unreadable spend file or another run's lock stops the run", () => {
  const dir = place();
  writeFileSync(join(dir, "spend.json"), "{\"requests\": [");
  assert.equal(run(dir, "valid", "--budget", "5").calls.length, 0);
  const other = place();
  writeFileSync(join(other, "spend.json.lock"), "");
  const r = run(other, "valid", "--budget", "5");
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
