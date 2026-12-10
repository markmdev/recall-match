// The check: which of a hospital's units do these recalls name?
//   1. link each maker-and-model on the hospital's list to the recalls about that product
//   2. for each link that stands (exact wording, or a loose one a person confirmed), ask the matcher about every unit
//   3. a unit whose serial a recall of its maker lists for another product goes to a person
import { decide, listedIn, withoutSuffix } from "../matcher/decide.js";
import { firmWithin, linker, makerNames, namesMaker } from "../matcher/link.js";
import { barcode, gtinOk, gtinsOf, has, listKinds, norm, once, parse } from "../matcher/parse.js";
import { excerpt, quote } from "../matcher/quote.js";
import { UNKNOWN } from "./words.js";

const ORDER = { no: 0, check: 1, yes: 2 };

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
      known.set(maker, recalls.some((r) => namesMaker(names, r) || firmWithin(maker, r)));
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
  const named = once(parsed, "names " + as, () => has(recall.product, as) || (once(parsed, "upper", () => text.code.toUpperCase()).includes(as.toUpperCase()) && has(text.code, as)));
  return units.map((unit) => {
    if (!named) return { unit, answer: "unnamed", by: "the recall doesn't name this model", quote: null };
    if (!unit.serial || UNKNOWN.test(String(unit.serial).trim())) return { unit, answer: "check", by: "no serial on the list", quote: null };
    const read = barcode(unit.serial);
    if (!read) {
      const id = withoutSuffix(text.code, unit.serial), { answer, by } = decide(about, as, id, reading, parsed);
      const found = quote(about, as, id, answer, reading, parsed);
      return { unit, answer, by, quote: found && { ...found, ...excerpt(found.in === "product" ? recall.product : text.code, found.start, found.end) } };
    }
    return scanned(recall, text, about, as, unit, read, reading, parsed);
  });
}

/** An id kind as a barcode carries it, and the words for it. */
const AIS = [["serial", "Serial", "21"], ["lot", "Lot", "10"]];

/**
 * A GS1 barcode typed where a serial goes. Its serial (21) is asked only of the recall's serials, its lot (10) only of
 * its lots, and the stronger answer stands. A product code (01) the recall gives another product, or no id of the
 * kind the model's list is written in, leaves the unit to a person.
 */
function scanned(recall, text, about, as, unit, read, reading, parsed) {
  const quoted = (found, extra) => found && { ...found, ...extra, ...excerpt(found.in === "product" ? recall.product : text.code, found.start, found.end) };
  // on equal answers, the kind the model's list is written in speaks for the unit
  const listed = listKinds(parsed, as);
  let best = null;
  for (const [kind, noun] of AIS) {
    const id = read[kind];
    if (!id) continue;
    const said = decide(about, as, id, reading, parsed, kind);
    if (!best || ORDER[said.answer] > ORDER[best.answer] || (ORDER[said.answer] === ORDER[best.answer] && listed.has(kind) && !listed.has(best.kind))) best = { ...said, kind, noun, id };
  }
  const { kind, noun, id } = best;
  // the product code: one the recall gives another product while it gives this model its own
  const { own, others } = gtinsOf(parsed, as), gtin = norm(read.gtin);
  if (gtinOk(read.gtin) && !own.has(gtin) && (own.size || others.has(gtin))) {
    const where = (g) => new RegExp(`(?<!\\d)0*${g}(?!\\d)`, "u").exec(text.code);
    const mineAt = [...own].map((g) => where(g)).find(Boolean), theirs = mineAt ? null : where(gtin);
    const at = mineAt ?? theirs, found = at && { kind: "gtin", in: "code", start: at.index, end: at.index + at[0].length };
    const extra = { read: id, noun, gtin: read.gtin, ...(mineAt ? { own: mineAt[0] } : {}) };
    return { unit, answer: "check", by: "code: barcode product code isn't this model's", read: id,
      quote: found ? quoted(found, extra) : { kind: "gtin", ...extra } };
  }
  // the model's list is written in a kind of id the barcode doesn't carry
  const missing = best.answer === "no" && AIS.find(([k]) => !read[k] && listed.has(k));
  if (missing) {
    const found = quote(about, as, id, "no", reading, parsed, kind);
    return { unit, answer: "check", by: `code: barcode has no ${missing[0]}; listed by ${missing[0]}`, read: id,
      quote: found ? quoted(found, { kind: "missing", missing: missing[0], ai: missing[2], read: id, noun }) : { kind: "missing", missing: missing[0], ai: missing[2], read: id, noun } };
  }
  const found = quote(about, as, id, best.answer, reading, parsed, kind);
  return { unit, answer: best.answer, by: `${best.by}; barcode ${kind}`, read: id, readKind: kind, quote: quoted(found, { read: id, noun }) };
}

/** A unit cleared by its own line whose serial another line of the same notice lists: someone looks at it. */
export async function elsewhere(said, recall, siblings, text) {
  for (const other of siblings ?? []) {
    if (other.number === recall.number) continue;
    const t = await text(other.number), at = listedIn(t, said.read ?? said.unit.serial, said.readKind ?? null);
    if (at) return { ...said, answer: "check", by: said.by + ", then found on " + other.number, quote: { kind: "sibling", recall: other.number, in: "code", start: at.start, end: at.end, ...excerpt(t.code, at.start, at.end) } };
  }
  return said;
}

/**
 * units: [{ id, maker, model, serial, ... }]. recalls: index lines. text(number): a recall's { code, reading? }, or a
 * promise of it.
 * verdicts: Map of linkKey to "confirmed" or "rejected", a person's answers on loose links.
 * every: all the index lines, so a unit can be found on another line of the same notice.
 * Returns { links, answers }: every link with its state ("exact", "confirmed", "rejected" or "asked"), and for each
 * link that stands, each unit's answer.
 */
export async function check(units, recalls, text, verdicts = new Map(), every = recalls) {
  const byNumber = new Map(recalls.map((r) => [r.number, r]));
  const lines = new Map();
  for (const r of every) {
    if (!lines.has(r.event)) lines.set(r.event, []);
    lines.get(r.event).push(r);
  }
  const links = link(units, recalls).map((l) => ({ ...l, state: l.kind === "exact" ? "exact" : verdicts.get(linkKey(l.maker, l.model, l.recall)) ?? "asked" }));
  const answers = [], parsedBy = new Map();
  for (const l of links) {
    if (l.state !== "exact" && l.state !== "confirmed") continue;
    const recall = byNumber.get(l.recall), t = await text(l.recall);
    if (!parsedBy.has(l.recall)) parsedBy.set(l.recall, parse(t.code, recall.product));
    const mine = units.filter((u) => u.maker === l.maker && u.model === l.model);
    for (const a of ask(recall, t, l.as, mine, parsedBy.get(l.recall))) answers.push({ recall: l.recall, ...(a.answer === "no" ? await elsewhere(a, recall, lines.get(recall.event), text) : a) });
  }
  answers.push(...(await onOtherProducts(units, recalls, text, links, answers, parsedBy)));
  return { links, answers };
}

async function onOtherProducts(units, recalls, text, links, answers, parsedBy) {
  const event = new Map(recalls.map((r) => [r.number, r.event]));
  const had = new Set([...links.map((l) => l.maker + "\u0001" + l.model + "\u0001" + l.recall), ...answers.map((a) => a.unit.id + "\u0001" + event.get(a.recall))]);
  const listed = new Map(), byMaker = new Map(), out = [];
  const idsOf = async (r) => {
    if (!listed.has(r.number)) {
      if (!parsedBy.has(r.number)) parsedBy.set(r.number, parse((await text(r.number)).code, r.product));
      listed.set(r.number, new Set(parsedBy.get(r.number).blocks.flatMap((b) => [...b.ids])));
    }
    return listed.get(r.number);
  };
  for (const unit of units) {
    const serial = String(unit.serial ?? "").trim();
    if (serial.replace(/[^A-Za-z0-9]/g, "").length < 5 || UNKNOWN.test(serial)) continue;
    if (!byMaker.has(unit.maker)) {
      const names = makerNames(unit.maker);
      byMaker.set(unit.maker, recalls.filter((r) => namesMaker(names, r) || firmWithin(unit.maker, r)));
    }
    for (const r of byMaker.get(unit.maker)) {
      if (had.has(unit.maker + "\u0001" + unit.model + "\u0001" + r.number) || had.has(unit.id + "\u0001" + r.event)) continue;
      if (!(await idsOf(r)).has(norm(serial))) continue;
      const t = await text(r.number), at = listedIn(t, serial);
      if (!at) continue;
      had.add(unit.id + "\u0001" + r.event);
      out.push({ recall: r.number, unit, answer: "check", by: "the recall lists this serial for another of the maker's products", quote: { kind: "maker", in: "code", start: at.start, end: at.end, ...excerpt(t.code, at.start, at.end) } });
    }
  }
  return out;
}
