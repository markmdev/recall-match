#!/usr/bin/env node
// Makes the copy of the last 12 months of recalls that ships inside the app, from what data/fetch.py fetched and
// the readings data/read.js kept:
//
//   recalls/index.json        one line for each recall: number, its event, class, dates, firm, product, reason, the start of
//                             its lot and serial text, and its shard
//   recalls/<shard>.json.gz   the recalls' full lot and serial texts, the action asked for, and a model's reading
//                             where code can't read the text
//
// The app answers from this copy, so it does not need the FDA's server to be up.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { parse } from "../src/matcher/parse.js";
import { classOf, line } from "../src/recalls/line.js";

const here = (path) => new URL(path, import.meta.url).pathname;
const raw = JSON.parse(readFileSync(here("raw/openfda.json"), "utf8"));
const classes = Object.fromEntries(raw.enforcement.map((e) => [e.recall_number, classOf(e)]));
const reading = (number) => {
  const path = here(`readings/${number}.json`);
  if (!existsSync(path)) return null;
  const { products, short } = JSON.parse(readFileSync(path, "utf8"));
  return { products, short };
};

const out = here("../recalls");
mkdirSync(out, { recursive: true });
// Sites hold tasks and records against these recalls, so a new copy keeps every one the last copy had.
if (existsSync(`${out}/index.json`)) {
  const had = new Set(raw.recall.map((r) => r.product_res_number));
  const gone = JSON.parse(readFileSync(`${out}/index.json`, "utf8")).recalls.map((r) => r.number).filter((n) => !had.has(n));
  if (gone.length) throw new Error(`Not written: ${gone.length} recalls in recalls/ aren't in data/raw/ (${gone.slice(0, 5).join(", ")}${gone.length > 5 ? ", ..." : ""}). Fetch from the first day recalls/index.json has.`);
}
for (const file of readdirSync(out)) rmSync(`${out}/${file}`);

const SHARD = 4_000_000;      // characters of text in a shard, before it is packed
const index = [], shards = [];
let shard = {}, size = 0, unread = 0;
const close = () => {
  if (!size) return;
  shards.push(shard); shard = {}; size = 0;
};
for (const r of [...raw.recall].sort((a, b) => (a.product_res_number < b.product_res_number ? -1 : 1))) {
  const number = r.product_res_number, code = r.code_info ?? "", desc = r.product_description ?? "";
  const hard = parse(code, desc).flags.length > 0, read = hard ? reading(number) : null;
  if (hard && !read) unread++;
  if (size && size + code.length > SHARD) close();
  shard[number] = { code, action: r.action ?? "", ...(read ? { reading: read } : {}) };
  size += code.length + 1;
  index.push(line(r, classes[number], { shard: shards.length, hard, read: Boolean(read) }));
}
close();
let packed = 0;
shards.forEach((s, n) => {
  const bytes = gzipSync(JSON.stringify(s), { level: 9 });
  packed += bytes.length;
  writeFileSync(`${out}/${String(n).padStart(3, "0")}.json.gz`, bytes);
});
writeFileSync(`${out}/index.json`, JSON.stringify({ from: raw.from, to: raw.to, recalls: index }));
console.log(`${index.length} recalls posted from ${raw.from} to ${raw.to}, in ${shards.length} shards, ${(packed / 1e6).toFixed(1)} MB packed`);
console.log(`code can't read ${index.filter((r) => r.hard).length} of them; ${unread} of those have no reading yet`);
