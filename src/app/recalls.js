// The recalls the app answers from, inside Forge: the copy that ships with it, read from the files packed beside
// the function.
import { readFileSync } from "node:fs";
import { openStore } from "../recalls/store.js";

let store;
export function recalls() {
  store ??= openStore((name) => readFileSync(`./recalls/${name}`));
  return store;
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
