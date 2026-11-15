#!/usr/bin/env node
// Where code says it can't read a recall's lot and serial text, a model reads it, and code checks what it returns.
// One headless `claude -p` request for each such recall; each reading is kept in data/readings/<recall number>.json.
//
//   node data/read.js [--limit N] [--model sonnet] [--from data/raw/openfda.json | measure/sets.json] [--to data/readings]
//
// Recalls that already have a reading are left alone, so it can be stopped and run again.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "../src/matcher/parse.js";
import { reading, request } from "../src/matcher/reading.js";

const option = (name, otherwise) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : otherwise);
const model = option("--model", "sonnet"), limit = Number(option("--limit", "100000"));
const from = option("--from", new URL("raw/openfda.json", import.meta.url).pathname), to = option("--to", new URL("readings", import.meta.url).pathname);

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

async function read(recall) {
  const { prompt, short } = request(recall);
  const { out, err } = await claude(prompt);
  try {
    return { ...reading(JSON.parse(out).result, recall, short), model };
  } catch (error) {
    return { error: String(error.message).slice(0, 200), raw: out.slice(0, 300) + err.slice(0, 300) };
  }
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
