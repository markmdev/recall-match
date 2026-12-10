#!/usr/bin/env node
// Where code says it can't read a recall's lot and serial text, a model reads it, and code checks what it returns.
// One Messages API request for each such recall, paid from an Anthropic API key (never a Claude subscription), with
// fixed bounds and no retry or continuation; each reading is kept in data/readings/<recall number>.json.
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "../src/matcher/parse.js";
import { reading, request } from "../src/matcher/reading.js";
import { Ledger, MAX_OUT, MODEL, SYSTEM, costOf, dollars, options, reservation } from "./budget.js";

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
const API = (process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com").replace(/\/$/, "") + "/v1/messages";

/**
 * One Messages request, streamed, and never sent again: { text, stop, usage, error }. usage is the response's own
 * count, whole only when the stream reached its end; a request cut off or refused has none.
 */
async function ask(prompt) {
  const got = { text: "", stop: null, usage: null, error: null };
  let started = null;
  try {
    const response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: MAX_OUT, system: SYSTEM, messages: [{ role: "user", content: prompt }], stream: true }),
      signal: AbortSignal.timeout(900000),
    });
    if (!response.ok) throw new Error(`the API answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    let buffer = "";
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line.startsWith("data:")) continue;
        const event = JSON.parse(line.slice(5));
        if (event.type === "message_start") started = event.message.usage ?? {};
        else if (event.type === "content_block_delta" && event.delta?.type === "text_delta") got.text += event.delta.text;
        else if (event.type === "message_delta") { got.stop = event.delta?.stop_reason ?? null; if (started) got.usage = { ...started, ...event.usage }; }
        else if (event.type === "error") throw new Error(`the API stopped: ${JSON.stringify(event.error).slice(0, 200)}`);
      }
    }
    if (!got.stop) { got.usage = null; throw new Error("the answer stopped before its end"); }
  } catch (error) {
    got.error = String(error.message ?? error);
  }
  return got;
}

let stop = null;
async function read(recall) {
  const entry = ledger.charge(recall.number, model, recall.reserve);
  const { prompt, short } = request(recall);
  const answer = await ask(prompt);
  const cost = ledger.finish(entry, answer.usage ? costOf(answer.usage, model) : null);
  if (cost.over) stop = `${recall.number} reported ${dollars(cost.charged)}, above its worst case of ${dollars(recall.reserve)}, so the run stopped starting requests. Check the price table in data/budget.js.`;
  try {
    if (answer.error) throw new Error(answer.error);
    if (answer.stop !== "end_turn") throw new Error(`the answer ended with ${answer.stop}, not at its end`);
    return { ...reading(answer.text, recall, short), model };
  } catch (error) {
    return { error: String(error.message).slice(0, 200), raw: answer.text.slice(0, 300) };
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
}
console.log(`Spent ${dollars(ledger.spent)} of the ${dollars(budget)} budget, across every run.`);
if (stop) { console.log(stop); process.exitCode = 1; }
if (done < fits.length) console.log(`${fits.length - done} left unread to stay inside the budget.`);
if (failed) { console.log(`${failed} failed; run again to retry them`); process.exitCode = 1; }
