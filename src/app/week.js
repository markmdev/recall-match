// The weekly check: the recalls the FDA posted since the app's own copy was made, the classes it gave since, and
// a reading by Atlassian's model of each later recall whose text code can't read and that names a model on the list.
// The FDA's public data (openFDA) shows a recall some days after its posting date, and its class a week or two
// after that, so each check asks again for the 45 days before it, or from three weeks before the last check when
// that is longer ago, and keeps what it didn't have.
import { fetch } from "@forge/api";
import { kvs } from "@forge/kvs";
import { link, linkKey } from "../check/check.js";
import { parse } from "../matcher/parse.js";
import { classOf, line } from "../recalls/line.js";
import { put, rows } from "./db.js";
import { asApp, rest } from "./http.js";
import { setFields } from "./jira.js";
import { readHard, used } from "./reader.js";
import { codeHash, fresh, keepText, recalls, textOf } from "./recalls.js";
import { daysFor, dueOn, priorityOf } from "./tasks.js";

const DAYS_AGAIN = 45, DAYS_LATE = 21, DAY = 86400000;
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

/**
 * Open tasks of recalls the FDA has just classed take the class's priority, and a Class I recall's tasks also get
 * the shorter date, counted from today, with a comment saying why. Returns how many got the shorter date.
 */
async function reclass(classed) {
  if (!classed.length) return 0;
  const project = (await kvs.get("setup"))?.project, classes = new Map(classed.map((r) => [r.number, r.class]));
  const tasks = await rows(`SELECT unit_id, event, recall, issue_key, due FROM tasks WHERE outcome IS NULL AND recall IN (${classed.map(() => "?").join(", ")})`, ...classed.map((r) => r.number));
  const due = dueOn("I");
  let moved = 0;
  for (const t of tasks) {
    const recallClass = classes.get(t.recall), sooner = recallClass === "I" && t.due > due;
    const fields = { ...(project ? priorityOf(project, recallClass) : {}), ...(sooner ? { duedate: due } : {}) };
    if (!Object.keys(fields).length) continue;
    const refused = await setFields(asApp(), t.issue_key, fields);
    if (sooner && !refused.includes("duedate")) {
      await rest(asApp(), "POST", `/rest/api/3/issue/${t.issue_key}/comment`, { body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: `The FDA has now classed this recall as Class I. Recall Match moved the due date to ${due}: ${daysFor("I")} days from today.` }] }] } });
      await rows("UPDATE tasks SET due = ? WHERE unit_id = ? AND event = ?", due, t.unit_id, t.event);
      moved++;
    }
  }
  return moved;
}

export const reclassKept = (numbers) => reclass(numbers.map((n) => recalls().get(n)).filter((r) => r?.class));

/** Keeps a later recall: its texts first, whole, and then its line, which points at them. */
async function keep(made, text) {
  await keepText(made.number, text);
  await put("added", ["number", "event", "line"], [[made.number, made.event, JSON.stringify(made)]]);
}

/**
 * Atlassian's model reads the later recalls whose text code can't read, that it hasn't answered about yet, and that
 * name a model on the list (by its exact name, or one a person confirmed under Model names): a recall naming no model
 * the hospital owns is not worth the hospital's share of the spending. Newest first, until the time is up or the app
 * has reached its limit. A recall it answered about without a reading isn't asked again: the same text would cost
 * the same again. units: the list as just read from Assets. justCame: the numbers this check brought.
 * Returns { hard, earlier, mine, read }: the unread hard recalls, how many of them an earlier check brought, how many
 * name a model on the list, and how many the model read.
 */
export async function readUnread(store, units, until, justCame, report) {
  const unread = store.recalls.filter((r) => r.shard === undefined && r.hard && !r.read && !r.asked);
  const confirmed = new Set((await rows("SELECT maker, model, recall FROM links WHERE state = 'confirmed'")).map((l) => linkKey(l.maker, l.model, l.recall)));
  const named = new Set(link(units, unread).filter((l) => l.kind === "exact" || confirmed.has(linkKey(l.maker, l.model, l.recall))).map((l) => l.recall));
  const mine = unread.filter((r) => named.has(r.number)).sort((a, b) => (a.posted < b.posted ? 1 : -1));
  let read = 0;
  await kvs.set("ai", { ...(await used()), ledger: null });
  for (const [n, made] of mine.entries()) {
    const ai = await used();
    if (Date.now() > until || ai.stopped || ai.ledger) break;
    await report(`Atlassian's AI is reading the lots and serials of ${made.number}: ${n + 1} of ${mine.length}`);
    const text = await textOf(made.number), { asked, reading } = await readHard({ number: made.number, code: text.code, desc: made.product });
    if (!asked) continue;
    // The paid answer is kept first, in a row of its own; the recall's FDA text is left as it is. A start that finds
    // this row before the line below says the recall was read takes it from here, without asking the model again.
    await put("readings", ["number", "code_hash", "body"], [[made.number, codeHash(text.code), JSON.stringify(reading ? { reading } : { asked: true })]], 1);
    if (reading) { made.read = true; read++; } else made.asked = true;
    await put("added", ["number", "event", "line"], [[made.number, made.event, JSON.stringify(made)]]);
    store.add(made, reading ? { ...text, reading } : text);
  }
  return { hard: unread.length, earlier: unread.filter((r) => !justCame.has(r.number)).length, mine: mine.length, read };
}

/**
 * Brings in what the FDA published since: the new recall lines, and the classes it gave since. report(step) tells the
 * page. Its AI reading comes after, once the list is read: readUnread.
 * Returns { summary: { from, to, lines, events, classed, moved }, lines }.
 */
export async function bringNew(report, today = new Date()) {
  const store = await fresh();
  const last = new Date(((await kvs.get("week"))?.to ?? store.to) + "T00:00:00Z").getTime() - DAYS_LATE * DAY;
  const to = today.toISOString().slice(0, 10), from = new Date(Math.min(today.getTime() - DAYS_AGAIN * DAY, last)).toISOString().slice(0, 10);
  const [records, enforcement] = [await pull("recall", "event_date_posted", from, to), await pull("enforcement", "report_date", from, to)];
  const classes = new Map(enforcement.map((e) => [e.recall_number, classOf(e)]));

  const news = records.filter((r) => r.product_res_number && !store.get(r.product_res_number));
  if (news.length) await report(`Saving ${news.length === 1 ? "the recall line" : `the ${news.length.toLocaleString("en-US")} recall lines`} the FDA posted since the last check`);
  const lines = [];
  for (const r of news) {
    const code = r.code_info ?? "", made = line(r, classes.get(r.product_res_number), { hard: parse(code, r.product_description ?? "").flags.length > 0, read: false });
    await keep(made, { code, action: r.action ?? "" });
    store.add(made);
    lines.push(made);
  }

  const classed = store.recalls.filter((r) => !r.class && classes.get(r.number)).map((r) => { r.class = classes.get(r.number); return r; });
  await put("classes", ["number", "class"], classed.map((r) => [r.number, r.class]));
  const moved = await reclass(classed);
  return { summary: { from, to, lines: lines.length, events: new Set(lines.map((l) => l.event)).size, classed: classed.length, moved }, lines };
}
