// What each screen shows, read from what the last check kept.
import { kvs } from "@forge/kvs";
import { readFileSync } from "node:fs";
import { unplaced } from "../check/check.js";
import { listKey, offList, rows } from "./db.js";
import { asApp } from "./http.js";
import { states } from "./jira.js";
import { LIMIT_USD, used } from "./reader.js";
import { brief, checkedUpTo, recalls, textOf } from "./recalls.js";
import { ORDER, stillAsked, unitOf } from "./run.js";

export const parsed = (a) => ({ ...a, quote: a.quote ? JSON.parse(a.quote) : null });

/** Each unit's strongest answer for each recall the FDA posted: Map of "unit event" to its answer row. */
export function strongest(answers) {
  const out = new Map();
  for (const a of answers) {
    const key = a.unit_id + " " + a.event, had = out.get(key);
    if (!had || ORDER[a.answer] > ORDER[had.answer] || (a.answer === had.answer && !had.quote && a.quote)) out.set(key, a);
  }
  return out;
}

export function standing(answers, tasks) {
  const out = strongest(answers);
  for (const t of tasks) if (!out.has(t.unit_id + " " + t.event)) out.set(t.unit_id + " " + t.event, { unit_id: t.unit_id, event: t.event, recall: t.recall, answer: "none", quote: null });
  return out;
}

/** The sample hospital's units that were placed against recalls, held against what the check said of them. */
function sampleResult(units, answers, links) {
  const hospital = JSON.parse(readFileSync("./sample/hospital.json", "utf8"));
  const byTag = new Map(units.map((u) => [u.tag, u]));
  const answer = new Map(answers.map((a) => [a.unit_id + " " + a.recall, a]));
  const link = new Map(links.map((l) => [[l.maker, l.model, l.recall].join("\u0001"), l]));
  const tally = { yes: { yes: 0, check: 0, no: 0, waiting: 0 }, check: { yes: 0, check: 0, no: 0, waiting: 0 }, no: { yes: 0, check: 0, no: 0, waiting: 0 } };
  const differ = [];
  for (const p of hospital.units) {
    if (!p.placed) continue;
    const unit = byTag.get(p.tag);
    if (!unit) continue;
    const a = answer.get(unit.id + " " + p.placed.recall);
    const state = link.get([p.maker, p.model, p.placed.recall].join("\u0001"))?.state;
    const got = a ? a.answer : state === "asked" ? "waiting" : "no";
    tally[p.placed.expect][got]++;
    if (got !== p.placed.expect && got !== "waiting") differ.push({ unit: unitOf(unit), expect: p.placed.expect, how: p.placed.how, got, recall: p.placed.recall, event: p.placed.event, quote: a?.quote ? JSON.parse(a.quote) : null });
  }
  return { tally, differ };
}

async function unitsBy(units) {
  const setup = await kvs.get("setup"), out = new Map(units.map((u) => [u.id, unitOf(u)]));
  if (setup?.list) for (const u of await offList(listKey(setup.list))) if (!out.has(u.id)) out.set(u.id, { ...unitOf(u), gone: true });
  return { of: (id) => out.get(id) ?? { id, gone: true }, answer: (id, answer) => (!out.has(id) || out.get(id).gone ? "gone" : answer) };
}

const CLASS_RANK = { I: 0, II: 1, III: 2 };

/** Where these tasks' requests stand in Jira: { key: { done, status } }, a request Jira didn't return left out; null when Jira couldn't be asked. */
export async function inJira(tasks) {
  const keys = tasks.map((t) => t.issue_key).filter(Boolean);
  return keys.length ? states(asApp(), keys).catch(() => null) : {};
}

/**
 * Whether Jira confirms what the app recorded of a task: a task with what was done recorded counts only while Jira
 * returns its request as done. A request Jira doesn't return (deleted, or out of the app's sight), one open in Jira,
 * or any when Jira couldn't be asked, is not confirmed; except that what was recorded here because the request and
 * its unit were both gone (jira_missing) stands while Jira still doesn't return the request. jira: from inJira.
 */
export const confirmed = (t, jira) => !t.outcome || (jira !== null && (jira[t.issue_key] ? jira[t.issue_key].done : Boolean(Number(t.jira_missing))));

async function firstThings(units, answers, tasks, jira) {
  const store = recalls(), unit = await unitsBy(units);
  const task = new Map(tasks.map((t) => [t.unit_id + " " + t.event, t]));
  const events = new Map();
  for (const a of [...standing(answers, tasks).values()].map(parsed)) {
    const e = events.get(a.event) ?? { event: a.event, numbers: new Set(), yes: 0, check: 0, no: 0, none: 0, units: [] };
    e[a.answer]++;
    e.numbers.add(a.recall);
    const t = task.get(a.unit_id + " " + a.event);
    // Work left: a unit with no request or an open one, and one whose recorded close Jira no longer confirms.
    // When Jira couldn't be asked, a recorded close is unknown, not done.
    if ((a.answer !== "no" || t) && (!t?.outcome || !confirmed(t, jira))) e.units.push({ unit: unit.of(a.unit_id), answer: unit.answer(a.unit_id, a.answer), recall: a.recall, quote: a.quote, task: t ? { key: t.issue_key, due: t.due, unconfirmed: Boolean(t.outcome), unknown: Boolean(t.outcome) && jira === null } : null });
    events.set(a.event, e);
  }
  const rank = { yes: 0, check: 1 };
  const all = [...events.values()];
  const done = all.filter((e) => !e.units.length && e.yes + e.check + e.none > 0).length, clear = all.filter((e) => !e.units.length && e.yes + e.check + e.none === 0).length;
  const list = all.filter((e) => e.units.length).map((e) => {
    e.units.sort((a, b) => (rank[a.answer] ?? 2) - (rank[b.answer] ?? 2) || (a.unit.where < b.unit.where ? -1 : 1));
    const due = e.units.map((u) => u.task?.due).filter(Boolean).sort()[0] ?? null;
    return { ...brief(store.get([...e.numbers].sort()[0])), event: e.event, yes: e.yes, check: e.check, no: e.no, none: e.none, due, units: e.units };
  }).sort((a, b) => (CLASS_RANK[a.class] ?? 3) - (CLASS_RANK[b.class] ?? 3) || String(a.due ?? "9").localeCompare(String(b.due ?? "9")));
  const top = list.flatMap((e) => e.units.map((u) => ({ ...u, event: e.event }))).find((u) => u.answer === "yes" && u.quote?.in !== "product" && u.quote?.lines > 1);
  let around = null;
  if (top) {
    const code = (await textOf(top.recall)).code.split("\n");
    const from = Math.max(1, Math.min(top.quote.line - 3, code.length - 6));
    around = { unit: top.unit, recall: top.recall, event: top.event, line: top.quote.line, lines: top.quote.lines, from, text: code.slice(from - 1, from + 6).map((t) => t.replace(/\r/g, "")) };
  }
  const open = new Map();
  for (const { unit: u, answer } of list.flatMap((e) => e.units)) if (ORDER[answer] > (open.get(u.id) ?? ORDER.no)) open.set(u.id, ORDER[answer]);
  const left = (answer) => [...open.values()].filter((v) => v === ORDER[answer]).length;
  return { list, around, done, clear, open: { yes: left("yes"), check: left("check") } };
}

/**
 * What the app's copy of the FDA's recalls covers: from, the first posting day it asked openFDA for; earliest and
 * latest, the first and last posting dates among the recalls it has; to, the day it last asked openFDA (the shipped
 * copy's day, or the last weekly check's). The FDA posts late, so to is later than latest.
 */
export function coverage(store, week) {
  const posted = store.recalls.map((r) => r.posted).filter(Boolean).sort();
  return { events: new Set(store.recalls.map((r) => r.event)).size, lines: store.recalls.length, from: store.from, earliest: posted[0] ?? null, latest: posted.at(-1) ?? null, to: checkedUpTo(store, week) };
}

export async function results() {
  const setup = await kvs.get("setup");
  if (!setup?.list) return { setup: null };
  const [units, answers, links, tasks] = await Promise.all([
    rows("SELECT * FROM units"), rows("SELECT unit_id, recall, event, answer, quote FROM answers"), rows("SELECT maker, model, recall, kind, state FROM links"), rows("SELECT unit_id, event, recall, issue_key, due, outcome, jira_missing FROM tasks"),
  ]);
  const best = new Map();
  for (const a of answers) if (!best.has(a.unit_id) || ORDER[a.answer] > ORDER[best.get(a.unit_id)]) best.set(a.unit_id, a.answer);
  const count = (answer) => [...best.values()].filter((v) => v === answer).length;
  const store = recalls(), week = (await kvs.get("week")) ?? null, run = await kvs.get("run"), asked = links.filter((l) => l.state === "asked"), jira = await inJira(tasks.filter((t) => t.outcome));
  return {
    setup: { sample: Boolean(setup.sample), project: setup.project, list: { schemaId: setup.list.schemaId, typeId: setup.list.typeId } },
    week, ai: { ...(await used()), limit: LIMIT_USD },
    // WHY: a list an older version checked has its day only on its last run.
    checked: setup.checked ?? run?.done ?? week?.at ?? null,
    units: units.length, models: new Set(units.map((u) => u.maker + "\u0001" + u.model)).size,
    ...coverage(store, week),
    found: count("yes"), look: count("check"), clear: count("no"),
    recalls: new Set(answers.map((a) => a.event)).size,
    asked: asked.length, waiting: units.filter((u) => asked.some((l) => l.maker === u.maker && l.model === u.model)).length,
    unchecked: unplaced(units, store.recalls).filter((p) => p.why === "short").reduce((n, p) => n + p.units, 0),
    noRequest: [...strongest(answers).values()].filter((a) => a.answer !== "no" && !tasks.some((t) => t.unit_id === a.unit_id && t.event === a.event)).length,
    tasks: { open: tasks.filter((t) => !t.outcome).length, closed: tasks.filter((t) => t.outcome).length },
    sample: setup.sample ? sampleResult(units, answers, links) : null,
    jiraDown: jira === null,
    first: await firstThings(units, answers, tasks, jira),
  };
}

/** The names the hospital's list writes differently from the FDA: every loose link, with what was said of it. */
export async function looseLinks() {
  const [links, units] = await Promise.all([rows("SELECT * FROM links WHERE kind = 'loose' ORDER BY maker, model, recall"), rows("SELECT maker, model FROM units")]);
  const owned = new Map();
  for (const u of units) owned.set(u.maker + "\u0001" + u.model, (owned.get(u.maker + "\u0001" + u.model) ?? 0) + 1);
  return {
    links: links.map((l) => ({ maker: l.maker, model: l.model, units: owned.get(l.maker + "\u0001" + l.model) ?? 0, spelled: l.spelled, state: l.state, by: l.decided_by, at: l.decided_at, recall: { ...brief(recalls().get(l.recall)), product: recalls().get(l.recall).product } })),
    unplaced: unplaced(units, recalls().recalls),
  };
}

/**
 * The recalls that name a model on the hospital's list, with how their units stand. A recall shows as closed only
 * while Jira confirms every request recorded as done; otherwise it is reopened, and its record stays under Records.
 * Closed recalls come last.
 * live: ask Jira (the Teamwork Graph needs only which recalls there are).
 */
export async function myRecalls({ live = true } = {}) {
  const [answers, tasks, closed] = await Promise.all([rows("SELECT unit_id, recall, event, answer, quote FROM answers"), rows("SELECT unit_id, recall, event, outcome, issue_key, jira_missing FROM tasks"), rows("SELECT * FROM closed")]);
  const shut = new Map(closed.map((c) => [c.event, c]));
  const jira = live ? await inJira(tasks.filter((t) => t.outcome && shut.has(t.event))) : {};
  const doubt = new Set(live ? tasks.filter((t) => shut.has(t.event) && !confirmed(t, jira)).map((t) => t.event) : []);
  const store = recalls(), events = new Map(), all = standing(answers, tasks);
  for (const a of all.values()) {
    const e = events.get(a.event) ?? { event: a.event, yes: 0, check: 0, no: 0, none: 0, open: 0, done: 0, numbers: new Set() };
    e[a.answer]++;
    events.set(a.event, e);
  }
  for (const a of [...answers, ...all.values()]) events.get(a.event).numbers.add(a.recall);
  for (const t of tasks) { const e = events.get(t.event); if (e) e[t.outcome ? "done" : "open"]++; }
  const rank = { I: 0, II: 1, III: 2 };
  return [...events.values()].map((e) => {
    const first = store.get([...e.numbers].sort()[0]);
    return { ...e, numbers: [...e.numbers].sort(), ...brief(first), closed: doubt.has(e.event) ? null : shut.get(e.event) ?? null, reopened: doubt.has(e.event) };
  }).sort((a, b) => Boolean(a.closed) - Boolean(b.closed) || (rank[a.class] ?? 3) - (rank[b.class] ?? 3) || (a.posted < b.posted ? 1 : -1));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * What keeps a recall's record from closing, each with the words that say it: a unit with no task in Jira, a task
 * still open (a unit not found among them), a request Jira no longer returns, and a task the app holds as closed that
 * is open in Jira. Done counts only as Jira's own answer for each request. jira: each task's state in Jira, or null
 * when Jira couldn't be asked.
 */
export function holdsOf(units, jira) {
  const holds = [], tasks = units.map((u) => u.task).filter(Boolean);
  const none = units.filter((u) => u.noRequest).length;
  if (none) holds.push({ kind: "no request", n: none, says: `${plural(none, "unit has", "units have")} no request in Jira: Jira refused to open ${none === 1 ? "one" : "them"}, or ${none === 1 ? "its request was" : "their requests were"} replaced. The next check asks Jira again; a Jira admin can run it now under Recalls.` });
  const lost = tasks.filter((t) => !t.outcome && t.searched).length, open = tasks.filter((t) => !t.outcome && !t.searched).length;
  if (open) holds.push({ kind: "open", n: open, says: `${plural(open, "unit still needs", "units still need")} an outcome recorded.` });
  if (lost) {
    const done = tasks.filter((t) => !t.outcome && t.searched && t.doneInJira).map((t) => t.key);
    holds.push({ kind: "not found", n: lost, says: `${plural(lost, "unit was", "units were")} not found. Find ${lost === 1 ? "it" : "them"}, or record what became of ${lost === 1 ? "it" : "them"}.${done.length ? ` ${done.join(", ")}: Done in Jira, follow-up still needed. Reopen ${done.length === 1 ? "it" : "them"} in Jira, or record the search again here to reopen ${done.length === 1 ? "it" : "them"}.` : ""}` });
  }
  const keys = tasks.filter((t) => t.key).map((t) => t.key), recorded = tasks.filter((t) => t.outcome && t.key).map((t) => t.key);
  if (jira === null && keys.length) holds.push({ kind: "unknown", n: keys.length, says: "Jira didn't answer, so the app can't confirm where the requests stand there. Try again in a moment." });
  const missing = jira ? tasks.filter((t) => t.key && !jira[t.key] && !(t.outcome && t.jiraMissing)).map((t) => t.key) : [];
  if (missing.length) holds.push({ kind: "missing in Jira", n: missing.length, keys: missing, says: `${missing.join(", ")} ${missing.length === 1 ? "isn't" : "aren't"} in Jira any more, or the app can't see ${missing.length === 1 ? "it" : "them"}, so Jira can't confirm ${missing.length === 1 ? "it is" : "they are"} done. Restore ${missing.length === 1 ? "it" : "them"} from Jira's trash, or use what the page offers beside the unit: a new request, or, for a unit no longer on the list, recording what was done here.` });
  const reopened = jira ? recorded.filter((k) => jira[k] && !jira[k].done) : [];
  if (reopened.length) holds.push({ kind: "open in Jira", n: reopened.length, keys: reopened, says: `${reopened.join(", ")} ${reopened.length === 1 ? "is" : "are"} open in Jira, though what was done is recorded here. Close ${reopened.length === 1 ? "it" : "them"} in Jira, or record what was done again.` });
  return holds;
}

export async function record(event, at) {
  const [r] = await rows("SELECT body, sample FROM records WHERE event = ? AND closed_at = ?", event, at);
  return r ? { ...JSON.parse(r.body), sample: Boolean(Number(r.sample)) } : null;
}

/**
 * One recall the FDA posted: its product lines, and each of the hospital's units of its models with its answer and
 * task, and what keeps its record from closing. live: also ask Jira where each task stands.
 */
export async function recallPage(event, { live = true } = {}) {
  const [answers, tasks, units, closed, replaced] = await Promise.all([
    rows("SELECT * FROM answers WHERE event = ?", event), rows("SELECT * FROM tasks WHERE event = ?", event), rows("SELECT * FROM units"), rows("SELECT * FROM closed WHERE event = ?", event),
    rows("SELECT * FROM replaced WHERE event = ? ORDER BY replaced_at", event),
  ]);
  if (!answers.length && !tasks.length) return null;
  const store = recalls(), unit = await unitsBy(units), task = new Map(tasks.map((t) => [t.unit_id, t]));
  const jiraNow = live ? await inJira(tasks) : null;
  const numbers = [...new Set([...answers, ...tasks].map((a) => a.recall))].sort(), first = store.get(numbers[0]);
  const rank = { yes: 0, check: 1, none: 2, gone: 2, no: 3 };
  const shown = [...standing(answers, tasks).values()].map(parsed).map((a) => {
    const t = task.get(a.unit_id), answer = unit.answer(a.unit_id, a.answer), jira = t?.issue_key && jiraNow?.[t.issue_key];
    return { unit: unit.of(a.unit_id), answer, recall: a.recall, quote: a.quote, noRequest: !t && (answer === "yes" || answer === "check"),
      task: t ? { key: t.issue_key, due: t.due, opened: t.opened_at, answer: t.answer, answerWas: t.answer_was ?? null, answerChanged: t.answer_changed_at ?? null, comment: t.comment_state ?? null, commentProblem: t.comment_problem ?? null, outcome: t.outcome, note: t.note, by: t.closed_by, at: t.closed_at,
        jira: t.jira_status ?? null, moved: t.jira_moved == null ? null : Boolean(Number(t.jira_moved)),
        searched: t.searched_at ? { by: t.searched_by, at: t.searched_at, note: t.searched_note, reopened: t.searched_reopened ?? null } : null,
        doneInJira: Boolean(jira?.done), statusInJira: jira?.status ?? null, missingInJira: Boolean(live && jiraNow && t.issue_key && !jira),
        replacing: replaced.some((r) => r.unit_id === a.unit_id && r.issue_key === t.issue_key && stillAsked(t, r)), jiraMissing: Boolean(Number(t.jira_missing)) } : null,
      replaced: replaced.filter((r) => r.unit_id === a.unit_id).map((r) => { const was = JSON.parse(r.task); return { key: r.issue_key, outcome: was.outcome ?? null, note: was.note ?? null, by: was.closed_by ?? null, at: was.closed_at ?? null, searched: was.searched_at ? { by: was.searched_by, at: was.searched_at, note: was.searched_note } : null, replacedBy: r.replaced_by, replacedAt: r.replaced_at, newKey: r.new_key ?? null }; }) };
  }).sort((a, b) => rank[a.answer] - rank[b.answer] || (a.unit.where < b.unit.where ? -1 : 1));
  // A request gone from Jira: a new one is offered, or promised once asked for, only for a unit still on the list;
  // for one off it, what was done can be recorded here.
  for (const u of shown.filter((u) => u.task)) {
    const lost = u.task.missingInJira && !(u.task.outcome && u.task.jiraMissing);
    Object.assign(u.task, { offerReplace: lost && !u.unit.gone && !u.task.replacing, promisedReplace: lost && !u.unit.gone && u.task.replacing, recordHere: lost && Boolean(u.unit.gone) });
  }
  const holds = live ? holdsOf(shown, jiraNow) : [];
  const current = closed[0] && !holds.length ? { ...closed[0], at: closed[0].closed_at } : null;
  return {
    event, ...brief(first), reason: first.reason, action: (await textOf(first.number)).action ?? "",
    lines: numbers.map((n) => brief(store.get(n))),
    // Closed only while Jira confirms it: a recall whose requests Jira no longer holds as done is open again, and
    // the record made when it closed stays under Records.
    closed: current, reopened: Boolean(closed[0] && holds.length),
    ...(live && current ? { savedRecord: await record(event, current.at) } : {}),
    units: shown,
    holds,
  };
}
