// The whole matcher: is this unit (a model and a lot or serial) named by this recall?
//   "yes"    the recall names the unit
//   "check"  the recall names the model, but its list can't decide the unit: a person looks
//   "no"     the recall doesn't name it
// Code reads the recall's text where it can. Where it says it can't (parse's flags), a model's reading of the text
// is used, and code has already checked that every id in that reading is written in the text.
import { soleLimit } from "./limits.js";
import { bare, beside, blocksFor, computable, fits, grouped, gtinOk, has, idPlace, inRange, isEnd, isDate, kindAt, match, norm, once, parse, tokens, versioned } from "./parse.js";

const names = (p, model) => (p.models ?? []).some((m) => has(String(m), model) || has(model, String(m)));

export function productsFor(reading, recall, model, parsed) {
  const products = reading.products;
  const mine = products.filter((p) => names(p, model));
  if (mine.length) return mine;
  const codes = once(parsed, "codes beside " + model, () => new Set(parsed.blocks.filter((x) => has(x.text, model)).flatMap((x) => tokens(x.text)).concat(beside(recall.desc, model)).map(norm)));
  const placed = products.filter((p) => (p.models ?? []).some((m) => codes.has(norm(String(m)))));
  if (placed.length) return placed;
  const unnamed = products.filter((p) => !(p.models ?? []).length);
  return unnamed.length || products.length !== 1 ? unnamed : products;
}

/**
 * Whether the text's own words can name an id read as `kind` (a barcode's serial or lot) where they write `written`:
 * "yes", "if" (the text doesn't say which kind it is) or null (it is the other kind). Unkinded ids fit anywhere.
 */
function writtenFits(recall, written, kind) {
  if (!kind) return "yes";
  const at = [...recall.code.matchAll(new RegExp(`(?<![A-Za-z0-9])0*${escape(norm(written))}(?![A-Za-z0-9])`, "giu"))].map((m) => fits(kindAt(recall, m.index), kind));
  return at.includes("yes") ? "yes" : at.includes("if") || !at.length ? "if" : null;
}

/** The same question asked of a model's reading: { products: [{ models, all, ids, ranges, condition }], short }. */
function matchReading(reading, recall, model, ident, parsed, kind = null) {
  const products = reading.products;
  if (!products.some((p) => names(p, model)) && !has(recall.desc, model) && !has(recall.code, model)) return "no";
  const mine = productsFor(reading, recall, model, parsed);
  if (!mine.length) return "check";
  const i = norm(ident);
  const listed = (p) => (p.ids ?? []).some((x) => norm(x) === i) && writtenFits(recall, ident, kind) !== null;
  let out = "no";
  for (const p of mine) {
    // a unit the reading lists under a condition (a software version, a date) is still a unit to look at
    const id = (p.ids ?? []).find((x) => norm(String(x)) === i || (bare(i).length >= 4 && bare(String(x)) === bare(i)));
    const fit = id === undefined ? null : writtenFits(recall, String(id), kind);
    if (fit) {
      if (!p.condition && fit === "yes") return "yes";
      out = "check";
      continue;
    }
    // a product whose words are one limit on its lots or serials: the limit's own id, when the words include it
    const limit = soleLimit(p.condition, recall.code);
    if (limit && limit.value === i && fits(limit.kind, kind) !== null) {
      const owned = names(p, model) || mine.length === 1;
      if (owned && limit.inclusive && fits(limit.kind, kind) === "yes" && !versioned(recall.desc)) return "yes";
      out = "check";
      continue;
    }
    const read = (p.ranges ?? []).filter((r) => r && typeof r === "object" && !Array.isArray(r)).map((r) => [String(r.from ?? ""), String(r.to ?? "")])
      .filter(([a]) => writtenFits(recall, a, kind) !== null);
    const ranges = read.filter(([a, z]) => once(recall, "written range " + a + " " + z, () => between(recall.code, a, z)));
    if (read.some(([a, z]) => !ranges.some(([b, y]) => a === b && z === y) && (norm(a) === i || norm(z) === i))) return p.condition || writtenFits(recall, ident, kind) !== "yes" ? "check" : "yes";
    const inside = ranges.filter(([a, z]) => inRange(i, a, z));
    if (inside.length) {
      if (!p.condition && inside.some(([a, z]) => (!grouped(a, z) || isEnd(i, a, z)) && writtenFits(recall, a, kind) === "yes")) return "yes";
      out = "check";
      continue;
    }
    if (read.some(([a, z]) => !computable(a, z) || inRange(i, a, z))) out = "check";
    if (p.all && !p.condition && !versioned(recall.desc) && ALL_WORD.test(recall.code)) return "yes";
    if (p.condition || p.all || !((p.ids ?? []).length || ranges.length || read.length)) out = "check";
  }
  if (out === "no" && products.some(listed)) out = "check";
  return out;
}

const ALL_WORD = /(?<![A-Za-z])all(?![A-Za-z])/iu;

/** The text puts "to", "through" or a dash between a range's two ends. */
function between(code, a, z) {
  const ends = new RegExp(`(?<![A-Za-z0-9])(?:${escape(a)}\\s*(?:to|through|thru|-|–|—|up\\s+to(?:\\s+and\\s+including)?)\\s*${escape(z)}|between\\s+${escape(a)}\\s+and\\s+${escape(z)})(?![A-Za-z0-9])`, "iu");
  return ends.test(code);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** The id is in the recall's own text, and the recall names the model: never answer "no" to that. */
function written(recall, model, ident, kind) {
  if (!once(recall, "names " + model, () => has(recall.code + " " + recall.desc, model))) return false;
  return Boolean(listedIn(recall, ident, kind));
}

/**
 * Where an id stands in a recall's lot and serial text (recall.code) as a word of its own, whatever its leading zeros:
 * { start, end } or null. kind: "serial" or "lot" when the id was read as one; the text's ids of the other kind don't count.
 */
export function listedIn(recall, ident, kind = null) {
  if (gtinOk(ident) || isDate(ident)) return null;
  const core = ident.replace(/^0+/, "") || ident;
  // A plain search first: it is many times faster than the pattern on a long text. It can only be trusted to say
  // "not there" when no letter of the text matches an ASCII letter by case alone without being one (ſ and the
  // Kelvin sign do).
  const upper = once(recall, "upper", () => (/[\u017f\u212a]/u.test(recall.code) ? null : recall.code.toUpperCase()));
  if (upper !== null && /^[\x20-\x7e]+$/.test(core) && !upper.includes(core.toUpperCase())) return null;
  const can = idPlace(recall);
  for (const m of recall.code.matchAll(new RegExp(`(?<![A-Za-z0-9])0*${escape(core)}(?![A-Za-z0-9])`, "giu"))) if (can(m.index) && fits(kindAt(recall, m.index), kind) !== null) return { start: m.index, end: m.index + m[0].length };
  return null;
}

const SUFFIX = /may\s+(?:include|have|end\s+(?:in|with))\s+(?:an?\s+)?["“']?([A-Z])["”']?\s+at\s+the\s+end/iu;

export function withoutSuffix(code, ident) {
  const letter = SUFFIX.exec(code.slice(0, 5000))?.[1];
  const id = String(ident ?? "").trim();
  return letter && id.length > 1 && id.slice(-1).toUpperCase() === letter.toUpperCase() ? id.slice(0, -1) : ident;
}

const ORDER = { no: 0, check: 1, yes: 2 };

/**
 * recall: { code, desc }, the recall's lot and serial text and its product description.
 * reading: a model's reading of the text, or null when there is none. It is used only where code flags the text.
 * parsed: parse(recall.code, recall.desc), when the caller has it already.
 * kind: "serial" or "lot" when the unit's id was read as one (a barcode's (21) or (10)): only the recall's ids of that
 * kind name it, and one it doesn't say the kind of leaves it to a person.
 * Returns { answer, by }: by says who read the text.
 */
export function decide(recall, model, ident, reading = null, parsed = parse(recall.code, recall.desc), kind = null) {
  let answer = match(parsed, model, ident, kind), by = "code";
  if (parsed.flags.length) {
    if (!reading) {
      // Code can't be trusted with this text and nobody else has read it: a model the recall names goes to a person.
      if (answer === "no" && has(recall.code + " " + recall.desc, model)) answer = "check";
      by = "code, unsure";
    } else if (!blocksFor(parsed, model).groups) {
      // WHY: a reading can pool sibling models under one heading even when the FDA separates their barcode lists.
      const theirs = matchReading(reading, recall, model, ident, parsed, kind);
      if (reading.short) { answer = theirs; by = "model"; }
      // A long list was shortened for the model, so it saw the text's shape and code saw every id: take the stronger.
      else { answer = ORDER[theirs] > ORDER[answer] ? theirs : answer; by = "model and code"; }
    }
  }
  if (parsed.part) return { answer: "check", by: by + ": the list is a part's serials" };
  if (answer === "no" && written(recall, model, ident, kind)) return { answer: "check", by: by + ", then found in the text" };
  return { answer, by };
}
