// The weekly check: the recalls the FDA posted since the app's own copy was made, and the classes it gave since.
// The FDA's public data (openFDA) shows a recall some days after its posting date, and its class a week or two
// after that, so each check asks again for the 45 days before it, or from three weeks before the last check when
// that is longer ago, and keeps what it didn't have.
import { fetch } from "@forge/api";
import { kvs } from "@forge/kvs";
import { parse } from "../matcher/parse.js";
import { classOf, line } from "../recalls/line.js";
import { put, rows } from "./db.js";
import { asApp, rest } from "./http.js";
import { fresh } from "./recalls.js";
import { daysFor, dueOn } from "./tasks.js";

const DAYS_AGAIN = 45, DAYS_LATE = 21, PART = 200_000, DAY = 86400000;
const compact = (iso) => iso.replaceAll("-", "");

async function pull(dataset, field, from, to) {
  const found = [];
  for (let skip = 0; ; skip += 1000) {
    const response = await fetch(`https://api.fda.gov/device/${dataset}.json?search=${encodeURIComponent(`${field}:[${compact(from)} TO ${compact(to)}]`)}&limit=1000&skip=${skip}`);
    if (response.status === 404) return found;       // nothing in those days
    if (!response.ok) throw new Error(`The FDA's server answered ${response.status}. The next check asks again.`);
    const page = await response.json();
    found.push(...page.results);
    if (skip + 1000 >= page.meta.results.total) return found;
  }
}

/** Open tasks of a recall that was just classed I get the shorter date, counted from today, with a comment saying why. */
async function tighten(numbers) {
  if (!numbers.length) return 0;
  const tasks = await rows(`SELECT unit_id, event, issue_key, due FROM tasks WHERE outcome IS NULL AND recall IN (${numbers.map(() => "?").join(", ")})`, ...numbers);
  const due = dueOn("I");
  let moved = 0;
  for (const t of tasks) {
    if (t.due <= due) continue;
    await rest(asApp(), "PUT", `/rest/api/3/issue/${t.issue_key}`, { fields: { duedate: due }, update: { comment: [{ add: { body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: `The FDA has now classed this recall as Class I. Recall Match moved the due date to ${due}: ${daysFor("I")} days from today.` }] }] } } }] } });
    await rows("UPDATE tasks SET due = ? WHERE unit_id = ? AND event = ?", due, t.unit_id, t.event);
    moved++;
  }
  return moved;
}

/** Brings in what the FDA published since. Returns { summary: { from, to, lines, events, classed, moved }, lines }. */
export async function bringNew(today = new Date()) {
  const store = await fresh();
  const last = new Date(((await kvs.get("week"))?.to ?? store.to) + "T00:00:00Z").getTime() - DAYS_LATE * DAY;
  const to = today.toISOString().slice(0, 10), from = new Date(Math.min(today.getTime() - DAYS_AGAIN * DAY, last)).toISOString().slice(0, 10);
  const [records, enforcement] = [await pull("recall", "event_date_posted", from, to), await pull("enforcement", "report_date", from, to)];
  const classes = new Map(enforcement.map((e) => [e.recall_number, classOf(e)]));

  const news = records.filter((r) => r.product_res_number && !store.get(r.product_res_number));
  const lines = [];
  for (const r of news) {
    const code = r.code_info ?? "", made = line(r, classes.get(r.product_res_number), { hard: parse(code, r.product_description ?? "").flags.length > 0, read: false });
    const body = JSON.stringify({ code, action: r.action ?? "" });
    await put("added_text", ["number", "part", "body"], Array.from({ length: Math.ceil(body.length / PART) }, (_, n) => [made.number, n, body.slice(n * PART, n * PART + PART)]), 1);
    await put("added", ["number", "event", "line"], [[made.number, made.event, JSON.stringify(made)]]);
    store.add(made);
    lines.push(made);
  }

  const classed = store.recalls.filter((r) => !r.class && classes.get(r.number)).map((r) => { r.class = classes.get(r.number); return r; });
  await put("classes", ["number", "class"], classed.map((r) => [r.number, r.class]));
  const moved = await tighten(classed.filter((r) => r.class === "I").map((r) => r.number));
  return { summary: { from, to, lines: lines.length, events: new Set(lines.map((l) => l.event)).size, classed: classed.length, moved }, lines };
}
