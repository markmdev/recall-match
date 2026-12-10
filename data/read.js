#!/usr/bin/env node
// Where code says it can't read a recall's lot and serial text, a model reads it, and code checks what it returns.
// One headless `claude -p` request for each such recall, paid from an Anthropic API key, never a Claude
// subscription; each reading is kept in data/readings/<recall number>.json.
//
//   ANTHROPIC_KEY_FILE=<file holding the key> node data/read.js --budget USD [--each USD] [--limit N]
//       [--model claude-sonnet-5-5] [--from data/raw/openfda.json | measure/sets.json] [--to data/readings]
//       [--spend data/spend.json]
//   node data/read.js --dry-run [...]
//
// --budget is the most spent in all, across every run that shares the spend file (data/budget.js says how a
// request's worst case is priced and charged). A request starts only when its worst case fits what is left, and
// never when that worst case is above --each (default $1). --dry-run counts what it would read and calls nothing.
// Recalls that already have a reading are left alone, so it can be stopped and run again.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "../src/matcher/parse.js";
import { reading, request } from "../src/matcher/reading.js";
import { Ledger, MAX_OUT, MODEL, SYSTEM, dollars, options, reservation } from "./budget.js";

const option = (name, otherwise) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : otherwise);
const dry = process.argv.includes("--dry-run"), model = option("--model", MODEL), limit = Number(option("--limit", "100000")), AT_ONCE = 8;
const from = option("--from", new URL("raw/openfda.json", import.meta.url).pathname), to = option("--to", new URL("readings", import.meta.url).pathname);
const spendPath = option("--spend", new URL("spend.json", import.meta.url).pathname);
const { budget, each } = options({ budget: Number(option("--budget", "NaN")), each: Number(option("--each", "1")), limit, model, dry });

const ledger = new Ledger(spendPath);
if (!dry) {
  ledger.hold();                                  // before anything reads what is spent: holding it reads it again
  process.on("exit", () => ledger.release());
}
const source = JSON.parse(readFileSync(from, "utf8"));
const recalls = source.recall
  ? source.recall.map((r) => ({ number: r.product_res_number, code: r.code_info ?? "", desc: r.product_description ?? "" }))
  : source.flatMap((set) => set.recalls.map((r) => ({ number: r.number, code: r.code, desc: r.description })));
const todo = recalls.filter((r) => parse(r.code, r.desc).flags.length && !existsSync(`${to}/${r.number}.json`)).slice(0, limit)
  .map((r) => ({ ...r, reserve: reservation(request(r).prompt, model) }));
const fits = todo.filter((r) => r.reserve <= each), tooBig = todo.length - fits.length;
const held = fits.reduce((n, r) => n + r.reserve, 0);
console.log(`${recalls.length} recalls; ${todo.length} have text code can't read and no reading yet.`);
if (tooBig) console.log(`${tooBig} of them could cost more than --each (${dollars(each)}) with ${model}, so they are skipped.`);
console.log(`${dollars(ledger.spent)} spent by earlier runs (${spendPath}).`);
if (ledger.unsettled) console.log(`${ledger.unsettled} requests from an earlier run never reported a cost; their worst case stays counted.`);
if (dry) {
  console.log(`A real run would read ${fits.length} with ${model}. Each is reserved at its worst case (up to ${MAX_OUT.toLocaleString("en-US")} tokens of answer) before it starts, ${dollars(held)} for all of them, and charged what it reports when it ends.`);
  process.exit(0);
}
if (!fits.length) process.exit(0);
const smallest = Math.min(...fits.map((r) => r.reserve));
if (budget - ledger.spent < smallest) {
  console.log(`Only ${dollars(Math.max(0, budget - ledger.spent))} of the ${dollars(budget)} budget is left, less than one reading's worst case (${dollars(smallest)}). Nothing was started.`);
  process.exit(1);
}

if (!process.env.ANTHROPIC_KEY_FILE || !existsSync(process.env.ANTHROPIC_KEY_FILE)) throw new Error("Set ANTHROPIC_KEY_FILE to a file holding an Anthropic API key: readings are paid from a key, never a subscription.");
const key = readFileSync(process.env.ANTHROPIC_KEY_FILE, "utf8").trim();
const config = mkdtempSync(join(tmpdir(), "recall-readings-"));     // a Claude Code with nobody's settings, sign-in or history
const env = { ...process.env, ANTHROPIC_API_KEY: key, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(MAX_OUT), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
delete env.ANTHROPIC_AUTH_TOKEN;
delete env.CLAUDE_CODE_OAUTH_TOKEN;

function claude(prompt, reserve) {
  return new Promise((resolve) => {
    const child = spawn("claude", ["-p", "--model", model, "--system-prompt", SYSTEM, "--strict-mcp-config", "--setting-sources", "", "--tools", "",
      "--no-session-persistence", "--max-budget-usd", (reserve / 1e6).toFixed(6), "--output-format", "json"], { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    const timer = setTimeout(() => child.kill(), 900000);
    child.on("close", () => { clearTimeout(timer); resolve({ out, err }); });
    child.on("error", () => {});
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
  });
}

let stop = null;
async function read(recall) {
  const entry = ledger.charge(recall.number, model, recall.reserve);
  const { prompt, short } = request(recall);
  const { out, err } = await claude(prompt, recall.reserve);
  let answer = null;
  try { answer = JSON.parse(out); } catch {}
  const cost = ledger.finish(entry, answer?.total_cost_usd);
  if (cost.over) stop = `${recall.number} reported ${dollars(cost.charged)}, above its worst case of ${dollars(recall.reserve)}, so the run stopped starting requests. Check the price table in data/budget.js.`;
  try {
    if (!answer) throw new Error("Claude Code's output wasn't JSON");
    if (answer.is_error) throw new Error(`Claude Code reported ${answer.subtype ?? "an error"}`);
    return { ...reading(answer.result, recall, short), model };
  } catch (error) {
    return { error: String(error.message).slice(0, 200), raw: out.slice(0, 300) + err.slice(0, 300) };
  }
}

mkdirSync(to, { recursive: true });
console.log(`Reading with ${model}: ${dollars(budget - ledger.spent)} left of the ${dollars(budget)} budget.`);
let next = 0, failed = 0, done = 0;
try {
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (!stop && next < fits.length && ledger.spent + fits[next].reserve <= budget) {
      const recall = fits[next++];
      const made = await read(recall);
      done++;
      if (made.error) { failed++; console.log(`${recall.number}: failed: ${made.error} ${made.raw.replaceAll("\n", " ").slice(0, 160)}`); continue; }
      writeFileSync(`${to}/${recall.number}.json`, JSON.stringify(made, null, 1) + "\n");
      console.log(`${recall.number}: ${made.products.length} products, ${made.products.reduce((n, p) => n + p.ids.length, 0)} ids, ${made.dropped} not in the text${made.short ? "" : ", shortened"}; ${dollars(ledger.spent)} spent`);
    }
  }));
} finally {
  ledger.release();
  rmSync(config, { recursive: true, force: true });
}
console.log(`Spent ${dollars(ledger.spent)} of the ${dollars(budget)} budget, across every run.`);
if (stop) { console.log(stop); process.exitCode = 1; }
if (done < fits.length) console.log(`${fits.length - done} left unread to stay inside the budget.`);
if (failed) { console.log(`${failed} failed; run again to retry them`); process.exitCode = 1; }
