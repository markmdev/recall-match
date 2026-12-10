import { kvs } from "@forge/kvs";
import { UNKNOWN } from "../check/words.js";
import { rows } from "./db.js";
import { brief, fresh, textOf } from "./recalls.js";
import { unitOf } from "./run.js";

const escaped = (id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const said = (words, id) => Boolean(id) && id.length >= 4 && !UNKNOWN.test(id) && new RegExp(`(?<![\\p{L}\\p{N}])${escaped(id)}(?![\\p{L}\\p{N}])`, "iu").test(words);

/**
 * The Clinical Engineering guidance on a help center request that names a unit whose model a Class I FDA recall
 * names. Whoever can see the request sees it, customers without a Jira licence among them, so it holds only what the
 * request itself says (the tag or serial its words name, or that a unit was picked in it) and the FDA's public record
 * of each such recall. It says nothing of the unit itself: not its ward, owner or other identifiers, not whether the
 * recall's list names its serial, and not whether anyone is working on it, so nothing in it changes with what the
 * hospital's staff record.
 */
export async function ward({ words, objects }) {
  if (!(await kvs.get("setup"))?.ready) return { units: [] };
  const units = (await rows("SELECT * FROM units")).map(unitOf).filter((u) => objects.includes(u.id) || said(words, u.tag) || said(words, u.serial));
  if (!units.length) return { units: [] };
  const store = await fresh();
  const links = await rows("SELECT maker, model, recall FROM links WHERE kind = 'exact' OR state = 'confirmed'");
  const out = [];
  for (const u of units) {
    const numbers = [...new Set(links.filter((l) => l.maker === u.maker && l.model === u.model && store.get(l.recall)?.class === "I").map((l) => l.recall))].sort();
    if (!numbers.length) continue;
    const recalls = [];
    for (const n of numbers) recalls.push({ ...brief(store.get(n)), action: (await textOf(n)).action ?? "" });
    out.push({ named: said(words, u.tag) ? u.tag : said(words, u.serial) ? u.serial : null, recalls });
  }
  return { units: out };
}
