// The recalls the app answers from, inside Forge: the copy that ships with it, read from the files packed beside
// the function.
import { readFileSync } from "node:fs";
import { kvs } from "@forge/kvs";
import { openStore } from "../recalls/store.js";
import { ready, rows } from "./db.js";

let store;
export function recalls() {
  store ??= openStore((name) => readFileSync(`./recalls/${name}`));
  return store;
}

/** The same, with what the weekly check added since: newer recalls, and classes the FDA published later. */
export async function fresh() {
  const store = recalls();
  const [added, classes] = await Promise.all([rows("SELECT line FROM added"), rows("SELECT number, class FROM classes")]);
  for (const row of added) store.add(JSON.parse(row.line));
  for (const c of classes) if (store.get(c.number)) store.get(c.number).class = c.class;
  return store;
}

export const known = async () => {
  if (!(await kvs.get("schema"))) return recalls();
  await ready();
  return fresh();
};

export const checkedUpTo = (store, week) => (week?.to > store.to ? week.to : store.to);

/** A recall's texts, wherever they are kept. */
export async function textOf(number) {
  const store = recalls();
  if (!store.ready(number)) {
    const parts = await rows("SELECT body FROM added_text WHERE number = ? ORDER BY part", number);
    store.add(store.get(number), JSON.parse(parts.map((p) => p.body).join("")));
  }
  return store.text(number);
}

/** A recall's line as a screen needs it: no long texts. */
export const brief = (r) => ({ number: r.number, event: r.event, class: r.class, posted: r.posted, firm: r.firm, product: r.product.replace(/\s+/g, " ").slice(0, 220), id: r.id });

/** Recalls whose number, firm or product holds every word asked for, newest first. */
export function search(words, most = 25) {
  const parts = words.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const r of recalls().recalls) {
    const hay = (r.number + " " + r.firm + " " + r.product).toLowerCase();
    if (parts.every((p) => hay.includes(p))) out.push(r);
  }
  out.sort((a, b) => (a.posted < b.posted ? 1 : a.posted > b.posted ? -1 : 0));
  return { total: out.length, recalls: out.slice(0, most).map(brief) };
}
