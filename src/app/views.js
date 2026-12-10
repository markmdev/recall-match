// What each screen shows, read from what the last check kept.
import { kvs } from "@forge/kvs";
import { readFileSync } from "node:fs";
import { unplaced } from "../check/check.js";
import { listKey, offList, rows } from "./db.js";
import { asApp } from "./http.js";
import { states } from "./jira.js";
import { LIMIT_USD, used } from "./reader.js";
import { brief, checkedUpTo, recalls, textOf } from "./recalls.js";
import { ORDER, unitOf } from "./run.js";
import { fdaPage } from "./tasks.js";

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

async function firstThings(units, answers, tasks) {
  const store = recalls(), unit = await unitsBy(units);
  const task = new Map(tasks.map((t) => [t.unit_id + " " + t.event, t]));
  const events = new Map();
  for (const a of [...standing(answers, tasks).values()].map(parsed)) {
    const e = events.get(a.event) ?? { event: a.event, numbers: new Set(), yes: 0, check: 0, no: 0, none: 0, units: [] };
    e[a.answer]++;
    e.numbers.add(a.recall);
    const t = task.get(a.unit_id + " " + a.event);
    if ((a.answer !== "no" || t) && !t?.outcome) e.units.push({ unit: unit.of(a.unit_id), answer: unit.answer(a.unit_id, a.answer), recall: a.recall, quote: a.quote, task: t ? { key: t.issue_key, due: t.due } : null });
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
  const top = list.flatMap((e) => e.units).find((u) => u.answer === "yes" && u.quote?.in !== "product" && u.quote?.lines > 1);
  let around = null;
  if (top) {
    const code = (await textOf(top.recall)).code.split("\n");
    const from = Math.max(1, Math.min(top.quote.line - 3, code.length - 6));
    around = { unit: top.unit, recall: top.recall, line: top.quote.line, lines: top.quote.lines, from, text: code.slice(from - 1, from + 6).map((t) => t.replace(/\r/g, "")) };
  }
  return { list, around, done, clear };
}

export async function results() {
  const setup = await kvs.get("setup");
  if (!setup?.list) return { setup: null };
  const [units, answers, links, tasks] = await Promise.all([
    rows("SELECT * FROM units"), rows("SELECT unit_id, recall, event, answer, quote FROM answers"), rows("SELECT maker, model, recall, kind, state FROM links"), rows("SELECT unit_id, event, recall, issue_key, due, outcome FROM tasks"),
  ]);
  const best = new Map();
  for (const a of answers) if (!best.has(a.unit_id) || ORDER[a.answer] > ORDER[best.get(a.unit_id)]) best.set(a.unit_id, a.answer);
  const count = (answer) => [...best.values()].filter((v) => v === answer).length;
  const store = recalls(), week = (await kvs.get("week")) ?? null;
  return {
    setup: { sample: Boolean(setup.sample), project: setup.project, list: { schemaId: setup.list.schemaId, typeId: setup.list.typeId } },
    week, ai: { ...(await used()), limit: LIMIT_USD },
    graph: { connected: Boolean(await kvs.get("connection")), recalls: Object.keys((await kvs.get("graph"))?.sent ?? {}).length },
    units: units.length, models: new Set(units.map((u) => u.maker + "\u0001" + u.model)).size,
    events: new Set(store.recalls.map((r) => r.event)).size, lines: store.recalls.length, from: store.from, to: checkedUpTo(store, week),
    found: count("yes"), look: count("check"), clear: count("no"),
    recalls: new Set(answers.map((a) => a.event)).size,
    asked: links.filter((l) => l.state === "asked").length,
    tasks: { open: tasks.filter((t) => !t.outcome).length, closed: tasks.filter((t) => t.outcome).length },
    sample: setup.sample ? sampleResult(units, answers, links) : null,
    first: await firstThings(units, answers, tasks),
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

/** The recalls that name a model on the hospital's list, with how their units stand. */
export async function myRecalls() {
  const [answers, tasks, closed] = await Promise.all([rows("SELECT unit_id, recall, event, answer, quote FROM answers"), rows("SELECT unit_id, recall, event, outcome FROM tasks"), rows("SELECT * FROM closed")]);
  const store = recalls(), events = new Map(), all = standing(answers, tasks);
  for (const a of all.values()) {
    const e = events.get(a.event) ?? { event: a.event, yes: 0, check: 0, no: 0, none: 0, open: 0, done: 0, numbers: new Set() };
    e[a.answer]++;
    events.set(a.event, e);
  }
  for (const a of [...answers, ...all.values()]) events.get(a.event).numbers.add(a.recall);
  for (const t of tasks) { const e = events.get(t.event); if (e) e[t.outcome ? "done" : "open"]++; }
  const shut = new Map(closed.map((c) => [c.event, c]));
  const rank = { I: 0, II: 1, III: 2 };
  return [...events.values()].map((e) => {
    const first = store.get([...e.numbers].sort()[0]);
    return { ...e, numbers: [...e.numbers].sort(), ...brief(first), closed: shut.get(e.event) ?? null };
  }).sort((a, b) => (rank[a.class] ?? 3) - (rank[b.class] ?? 3) || (a.posted < b.posted ? 1 : -1));
}

/**
 * One recall the FDA posted: its product lines, and each of the hospital's units of its models with its answer and
 * task. live: also ask Jira which open tasks were closed there.
 */
export async function recallPage(event, { live = true } = {}) {
  const [answers, tasks, units, closed] = await Promise.all([
    rows("SELECT * FROM answers WHERE event = ?", event), rows("SELECT * FROM tasks WHERE event = ?", event), rows("SELECT * FROM units"), rows("SELECT * FROM closed WHERE event = ?", event),
  ]);
  if (!answers.length && !tasks.length) return null;
  const store = recalls(), unit = await unitsBy(units), task = new Map(tasks.map((t) => [t.unit_id, t]));
  const open = tasks.filter((t) => !t.outcome && t.issue_key).map((t) => t.issue_key);
  const inJira = live && open.length ? await states(asApp(), open).catch(() => ({})) : {};
  const numbers = [...new Set([...answers, ...tasks].map((a) => a.recall))].sort(), first = store.get(numbers[0]);
  const rank = { yes: 0, check: 1, none: 2, gone: 2, no: 3 };
  return {
    event, ...brief(first), reason: first.reason, action: (await textOf(first.number)).action ?? "", fda: fdaPage(first),
    lines: numbers.map((n) => ({ ...brief(store.get(n)), fda: fdaPage(store.get(n)) })),
    closed: closed[0] ?? null,
    units: [...standing(answers, tasks).values()].map(parsed).map((a) => {
      const t = task.get(a.unit_id);
      return { unit: unit.of(a.unit_id), answer: unit.answer(a.unit_id, a.answer), recall: a.recall, quote: a.quote,
        task: t ? { key: t.issue_key, due: t.due, opened: t.opened_at, answer: t.answer, outcome: t.outcome, note: t.note, by: t.closed_by, at: t.closed_at, doneInJira: Boolean(inJira[t.issue_key]?.done) } : null };
    }).sort((a, b) => rank[a.answer] - rank[b.answer] || (a.unit.where < b.unit.where ? -1 : 1)),
  };
}
