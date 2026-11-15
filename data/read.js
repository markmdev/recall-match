#!/usr/bin/env node
// Where code says it can't read a recall's lot and serial text, a model reads it, and code checks what it returns.
// One headless `claude -p` request for each such recall; each reading is kept in data/readings/<recall number>.json.
//
//   node data/read.js [--limit N] [--model sonnet] [--from data/raw/openfda.json | measure/sets.json] [--to data/readings]
//
// Recalls that already have a reading are left alone, so it can be stopped and run again.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse, shape } from "../src/matcher/parse.js";

const option = (name, otherwise) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : otherwise);
const model = option("--model", "sonnet"), limit = Number(option("--limit", "100000"));
const from = option("--from", new URL("raw/openfda.json", import.meta.url).pathname), to = option("--to", new URL("readings", import.meta.url).pathname);

const PROMPT = `You read the "code information" field of one FDA medical device recall and say which units it covers.

Return only JSON, no prose, in this form:
{"products": [{"models": [], "all": false, "ids": [], "ranges": [], "condition": ""}]}

- One entry for each product that has its own lots or serials. Models that share one list go in one entry.
- "models": every model, catalog, REF, part, item or product number of that product, exactly as written. When the code text names none, take them from the product description.
- "ids": each affected lot, batch, serial or system ID exactly as written, one string each. Never a UDI-DI or GTIN, a date, a catalog number, a document number or a software version.
- "ranges": for "A to B" or "A through B", {"from": "A", "to": "B"}, as written. A hyphen inside one id is not a range.
- "all": true only when every lot or serial of the product is covered, with no condition.
- "condition": when coverage depends on something that is not a list or range of lots or serials (a software version, manufacture or expiry dates, "and lower", a wildcard pattern, "see attachment", nothing stated at all), quote the words. Otherwise "".
- Where the text shows "[... N more like these ...]", a long list was shortened for you: give only the ids you can see.

Product description:
<description>
{desc}
</description>

Code information:
<code>
{code}
</code>`;
const WHOLE = 60000;      // a text up to this many characters is sent whole

/** Long runs of look-alike ids are cut to their first and last few, so the text's structure fits in one request. */
function shorten(code) {
  const out = [];
  let run = [];
  const core = (piece) => piece.replace(/^[.,;:()]+|[.,;:()]+$/g, "");
  const flush = () => {
    if (run.length > 12) out.push(...run.slice(0, 4), ` [... ${run.length - 6} more like these ...] `, ...run.slice(-2));
    else out.push(...run);
    run = [];
  };
  for (const piece of code.split(/([\s,;]+)/u)) {
    const t = core(piece);
    if (!piece.replace(/^[ ,;\n\t]+|[ ,;\n\t]+$/g, "")) { (run.length ? run : out).push(piece); continue; }
    const idLike = /\d/u.test(t) && !/[a-z]{3,}/.test(t);
    if (idLike && (!run.length || shape(t) === shape(core(run[0])))) run.push(piece);
    else {
      flush();
      (idLike ? run : out).push(piece);
    }
  }
  flush();
  return out.join("");
}

function claude(prompt) {
  return new Promise((resolve) => {
    const child = spawn("claude", ["-p", "--model", model, "--strict-mcp-config", "--output-format", "json"], { cwd: "/tmp", stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    const timer = setTimeout(() => child.kill(), 900000);
    child.on("close", () => { clearTimeout(timer); resolve({ out, err }); });
    child.stdin.end(prompt);
  });
}

/** The JSON object an answer opens with, whatever words follow it. */
function firstJson(text) {
  const a = text.indexOf("{");
  for (let z = text.lastIndexOf("}"); z > a; z = text.lastIndexOf("}", z - 1)) {
    try { return JSON.parse(text.slice(a, z + 1)); } catch { /* a shorter slice may be the object */ }
  }
  throw new Error("no JSON in the answer");
}

async function read(recall) {
  const short = recall.code.length <= WHOLE;
  const prompt = PROMPT.replace("{desc}", () => recall.desc.slice(0, 3000)).replace("{code}", () => (short ? recall.code : shorten(recall.code).slice(0, WHOLE)));
  const { out, err } = await claude(prompt);
  let products;
  try {
    products = firstJson(JSON.parse(out).result).products;
    if (!Array.isArray(products)) throw new Error("no products");
  } catch (error) {
    return { error: String(error.message).slice(0, 200), raw: out.slice(0, 300) + err.slice(0, 300) };
  }
  // An id the model returns counts only if it is written in the recall's text.
  const low = recall.code.toLowerCase();
  let dropped = 0;
  for (const p of products) {
    const kept = (p.ids ?? []).filter((i) => typeof i === "string" && low.includes(i.trim().toLowerCase()));
    dropped += (p.ids ?? []).length - kept.length;
    p.ids = kept;
  }
  return { products, short, dropped, model };
}

const source = JSON.parse(readFileSync(from, "utf8"));
const recalls = source.recall
  ? source.recall.map((r) => ({ number: r.product_res_number, code: r.code_info ?? "", desc: r.product_description ?? "" }))
  : source.flatMap((set) => set.recalls.map((r) => ({ number: r.number, code: r.code, desc: r.description })));
mkdirSync(to, { recursive: true });
const todo = recalls.filter((r) => parse(r.code, r.desc).flags.length && !existsSync(`${to}/${r.number}.json`)).slice(0, limit);
console.log(`${recalls.length} recalls; ${todo.length} to read with ${model}`);
let next = 0, failed = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < todo.length) {
    const recall = todo[next++];
    const reading = await read(recall);
    if (reading.error) { failed++; console.log(`${recall.number}: failed: ${reading.error} ${reading.raw.replaceAll("\n", " ").slice(0, 160)}`); continue; }
    writeFileSync(`${to}/${recall.number}.json`, JSON.stringify(reading, null, 1) + "\n");
    console.log(`${recall.number}: ${reading.products.length} products, ${reading.products.reduce((n, p) => n + p.ids.length, 0)} ids, ${reading.dropped} not in the text${reading.short ? "" : ", shortened"}`);
  }
}));
if (failed) { console.log(`${failed} failed; run again to retry them`); process.exitCode = 1; }
