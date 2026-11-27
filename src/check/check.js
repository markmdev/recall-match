// The check: which of a hospital's units do these recalls name?
//   1. link each maker-and-model on the hospital's list to the recalls about that product
//   2. for each link that stands (exact wording, or a loose one a person confirmed), ask the matcher about every unit
import { decide } from "../matcher/decide.js";
import { linker, makerNames, namesMaker } from "../matcher/link.js";
import { parse } from "../matcher/parse.js";
import { excerpt, quote } from "../matcher/quote.js";

export const linkKey = (maker, model, recall) => [maker, model, recall].join("\u0001");

/** Every link between the list's maker-and-model pairs and these recalls: [{ maker, model, recall, kind, as }]. */
export function link(units, recalls) {
  const pairs = new Map();
  for (const u of units) pairs.set(u.maker + "\u0001" + u.model, [u.maker, u.model]);
  const out = [];
  for (const [maker, model] of pairs.values()) {
    const find = linker(maker, model);
    if (!find) continue;
    for (const r of recalls) {
      const found = find(r);
      if (found) out.push({ maker, model, recall: r.number, ...found });
    }
  }
  return out;
}

/** The list's makers and models that no recall can reach. why: "maker", named in none of these recalls; "short", a maker or model too short to look for. */
export function unplaced(units, recalls) {
  const pairs = new Map();
  for (const u of units) {
    const key = u.maker + "\u0001" + u.model;
    if (!pairs.has(key)) pairs.set(key, { maker: u.maker, model: u.model, units: 0 });
    pairs.get(key).units++;
  }
  const known = new Map();
  const named = (maker) => {
    if (!known.has(maker)) {
      const names = makerNames(maker);
      known.set(maker, recalls.some((r) => namesMaker(names, r)));
    }
    return known.get(maker);
  };
  return [...pairs.values()].map((p) => ({ ...p, why: !linker(p.maker, p.model) ? "short" : named(p.maker) ? null : "maker" })).filter((p) => p.why);
}

/**
 * One recall asked about the units of one linked model.
 * recall: its index line. text: { code, reading? }. as: the model as the recall spells it.
 * Returns for each unit { unit, answer, by, quote }, quote being the recall's own words for the answer or null.
 */
export function ask(recall, text, as, units, parsed = parse(text.code, recall.product)) {
  const about = { code: text.code, desc: recall.product }, reading = text.reading ?? null;
  return units.map((unit) => {
    if (!unit.serial) return { unit, answer: "check", by: "no serial on the list", quote: null };
    const { answer, by } = decide(about, as, unit.serial, reading, parsed);
    const found = quote(about, as, unit.serial, answer, reading);
    return { unit, answer, by, quote: found && { ...found, ...excerpt(found.in === "product" ? recall.product : text.code, found.start, found.end) } };
  });
}

/**
 * units: [{ id, maker, model, serial, ... }]. recalls: index lines. text(number): a recall's { code, reading? }, or a
 * promise of it.
 * verdicts: Map of linkKey to "confirmed" or "rejected", a person's answers on loose links.
 * Returns { links, answers }: every link with its state ("exact", "confirmed", "rejected" or "asked"), and for each
 * link that stands, each unit's answer.
 */
export async function check(units, recalls, text, verdicts = new Map()) {
  const byNumber = new Map(recalls.map((r) => [r.number, r]));
  const links = link(units, recalls).map((l) => ({ ...l, state: l.kind === "exact" ? "exact" : verdicts.get(linkKey(l.maker, l.model, l.recall)) ?? "asked" }));
  const answers = [], parsedBy = new Map();
  for (const l of links) {
    if (l.state !== "exact" && l.state !== "confirmed") continue;
    const recall = byNumber.get(l.recall), t = await text(l.recall);
    if (!parsedBy.has(l.recall)) parsedBy.set(l.recall, parse(t.code, recall.product));
    const mine = units.filter((u) => u.maker === l.maker && u.model === l.model);
    for (const a of ask(recall, t, l.as, mine, parsedBy.get(l.recall))) answers.push({ recall: l.recall, ...a });
  }
  return { links, answers };
}
