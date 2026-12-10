#!/usr/bin/env node
// Refreshes the copy of recalls that ships in recalls/, with its readings, in one go:
//
//   npm run recalls -- --dry-run                                           what a refresh would fetch and buy; spends nothing
//   ANTHROPIC_KEY_FILE=<file holding the key> npm run recalls -- --budget USD [--each USD] [--model ID] [--until YYYY-MM-DD]
//
// 1. data/fetch.py fetches the FDA's device recalls from openFDA (free) from the first day recalls/ already has to
//    --until (today when left out), so no recall a site holds tasks for drops out.
// 2. data/read.js buys a reading for each recall whose lot and serial text code can't read and that has none yet,
//    never spending more than --budget in all, counted across runs in data/spend.json (data/budget.js). A dry run
//    counts them and stops here.
// 3. data/build.js packs recalls/ again, and refuses if a recall the last copy had would go.
//
// Then run `npm test` and `npm run measure`, and update the count of recalls in the README.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { MODEL, options } from "./budget.js";

const here = (path) => new URL(path, import.meta.url).pathname;
const args = process.argv.slice(2), dry = args.includes("--dry-run");
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const until = option("--until") ?? new Date().toISOString().slice(0, 10);
// The spending options are checked before anything is fetched; data/read.js checks them again.
options({ budget: Number(option("--budget") ?? NaN), each: Number(option("--each") ?? 1), model: option("--model") ?? MODEL, limit: 1, dry });
const shipped = JSON.parse(readFileSync(here("../recalls/index.json"), "utf8"));

const step = (command, ...rest) => {
  const ran = spawnSync(command, rest, { stdio: "inherit" });
  if (ran.status !== 0) process.exit(ran.status ?? 1);
};

console.log(`recalls/ has ${shipped.recalls.length} recalls posted from ${shipped.from} to ${shipped.to}. Fetching ${shipped.from} to ${until} from openFDA.`);
step("python3", here("fetch.py"), until, shipped.from);

const raw = JSON.parse(readFileSync(here("raw/openfda.json"), "utf8"));
const had = new Set(shipped.recalls.map((r) => r.number)), now = new Set(raw.recall.map((r) => r.product_res_number));
console.log(`${[...now].filter((n) => !had.has(n)).length} recalls are new since recalls/ was made.`);
const gone = [...had].filter((n) => !now.has(n));
if (gone.length) console.log(`${gone.length} recalls in recalls/ are no longer in openFDA's answer, so data/build.js will refuse to write.`);

const pass = ["--budget", "--each", "--model"].flatMap((name) => (option(name) ? [name, option(name)] : []));
step("node", here("read.js"), ...(dry ? ["--dry-run"] : []), ...pass);
if (dry) {
  console.log("Dry run: recalls/ is unchanged.");
  process.exit(0);
}
step("node", here("build.js"));
console.log("Now run `npm test` and `npm run measure`, and update the count of recalls in the README.");
