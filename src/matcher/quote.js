// The recall's own words for an answer: where in its lot and serial text the unit is named, or the words that
// leave it undecided, or the list it falls outside. A span of the text, so the screen can show the line and
// highlight the unit in it.
import { productsFor } from "./decide.js";
import { limitSpan, soleLimit } from "./limits.js";
import { ALL, CONDITION, DASH, LABEL, NOTE, PART, QUALIFIER, RANGE, bare, beside, blocksFor, computable, dashRange, each, fits, gtinOk, has, idPlace, inRange, kindAt, noUnits, norm, onListIf, once, scannedKind, tokens, versionWords } from "./parse.js";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const span = (kind, start, end) => ({ kind, start, end });
/** A range as matched, without the full stop that ends its sentence. */
const rangeSpan = (kind, code, m) => span(kind, m.index, m.index + m[0].replace(/[.,;]+$/, "").length);

/** Where the model's own part of the text starts: its first mention, or the top when the text never names it. */
function modelStart(code, desc, model) {
  const word = (w) => new RegExp(`(?<![A-Za-z0-9])${escape(w)}(?![A-Za-z0-9])`, "iu");
  const m = word(model).exec(code);
  if (m) return m.index;
  const at = beside(desc, model).filter((t) => /\d/u.test(t) && t.length > 3).map((t) => code.search(word(t))).filter((k) => k >= 0);
  return at.length ? Math.min(...at) : 0;
}

/** The first match at or after `from`, else the first match anywhere. */
function firstFrom(matches, from) {
  let first = null;
  for (const m of matches) {
    if (m.index >= from) return m;
    first ??= m;
  }
  return first;
}

/**
 * The id as the text writes it: the same, with other leading zeros, or with other punctuation inside. Never a list's
 * item number or a part of a model's or software version's name ("(5) Model Number: 722225", "R3.1").
 */
function listed(recall, ident, from, kind = null, groups = null) {
  const { code } = recall, i = norm(ident), place = idPlace(recall);
  const can = (at) => (!groups || (scannedKind(code, at) && groups.some((g) => at >= g.start && at < g.end))) && place(at) && fits(kindAt(recall, at), kind) !== null;
  const plain = new RegExp(`(?<![A-Za-z0-9])0*${escape(i)}(?![A-Za-z0-9])`, "giu");
  let m = firstFrom([...code.matchAll(plain)].filter((x) => can(x.index)), from);
  if (!m && bare(i).length >= 4) {
    const loose = new RegExp(`(?<![A-Za-z0-9])0*${[...bare(i)].map(escape).join("[^A-Za-z0-9\\s,;]?")}(?![A-Za-z0-9])`, "giu");
    m = firstFrom([...code.matchAll(loose)].filter((x) => can(x.index)), from);
  }
  if (!m && i.length >= 5 && !kind && !groups) {
    const at = code.toUpperCase().indexOf(i);
    if (at >= 0) return span("listed", at, at + i.length);
  }
  return m ? span("listed", m.index, m.index + m[0].length) : null;
}

const worded = (m) => ["to", "through", "thru"].includes(m[2].toLowerCase()) && /\d/u.test(m[1]) && /\d/u.test(m[3]);

function ranges(code) {
  const dashed = [...code.matchAll(DASH)].filter((m) => dashRange(m[1], m[3]));
  return [...code.matchAll(RANGE)].filter(worded).concat(dashed).sort((a, b) => a.index - b.index);
}

/** A range a model's reading gave, found again in the text. */
function readingRange(code, r) {
  const a = code.indexOf(String(r.from ?? ""));
  if (a < 0 || !r.from) return null;
  const z = code.indexOf(String(r.to ?? ""), a);
  return z >= 0 && z - a < 200 ? [a, z + String(r.to).length] : [a, a + String(r.from).length];
}


/** Words found again in the text, whatever the spaces between them. */
function find(code, words, from = 0) {
  const parts = words.trim().split(/\s+/).filter(Boolean).map(escape);
  if (!parts.length) return null;
  const m = firstFrom(code.matchAll(new RegExp(parts.join("\\s+"), "giu")), from);
  return m ? [m.index, m.index + m[0].length] : null;
}

/** From `start` to the end of its sentence or line, 160 characters at most. */
function toSentenceEnd(code, start, least) {
  const stop = /[\n;]|\.(?=\s|$)/gu;
  stop.lastIndex = least;
  const m = stop.exec(code);
  return Math.min(m ? m.index + (m[0] === "." ? 1 : 0) : code.length, start + 160);
}

/**
 * recall: { code, desc }. answer: what decide() said of this unit. reading: the model's reading, when there is one.
 * Returns { kind, start, end } in recall.code (or, with in: "product", in recall.desc), or null when the text has no
 * words to show for it.
 *   listed     the unit's id, as written          range      a range that holds it
 *   all        "all serial numbers"               condition  the words that leave the unit undecided
 *   elsewhere  the id, written under another product of the recall
 *   outside    a range of this model that the id is not in
 *   model      the model's name, where the text gives no list for it
 *   part       the words saying the list holds a part's serials, not the device's
 *   inclusive  a limit of the model's own lot or serial clause, which its words include
 * kind: "serial" or "lot" when the unit's id was read as one (a barcode's (21) or (10)).
 */
export function quote(recall, model, ident, answer, reading, parsed, kind = null) {
  const found = answered(recall, model, ident, answer, reading, parsed, kind);
  return found && !found.in && found.kind !== "list" ? { ...found, noun: found.noun ?? noun(recall, found.start) } : found;
}

/** The limit of the model's own lot or serial clause that this id is: { kind } or null. */
function ownLimit(recall, model, i, reading, parsed) {
  const read = reading && parsed.flags.length ? productsFor(reading, recall, model, parsed).map((p) => soleLimit(p.condition, recall.code)).find((l) => l?.value === i) : null;
  return read ?? (blocksFor(parsed, model).mine ?? []).flatMap((x) => x.limits).find((l) => l.value === i) ?? null;
}

const NOUN = { lot: "Lot", serial: "Serial" };

function answered(recall, model, ident, answer, reading, parsed, kind) {
  const { code } = recall, from = once(recall, "start of " + model, () => modelStart(code, recall.desc, model)), i = norm(ident);
  const groups = blocksFor(parsed, model).groups;
  if (groups) {
    if (answer === "yes") return listed(recall, ident, from, kind, groups);
    reading = null;
    const other = answer === "check" && under(parsed, i);
    if (other && !groups.some((g) => g.model === other)) {
      const { start, model: own } = groups[0];
      return { ...span("elsewhere", start, start + own.length), own, under: other };
    }
  }
  const written = () => once(recall, "ranges", () => ranges(code));
  const mine = () => (reading ? productsFor(reading, recall, model, parsed) : []);
  if (answer === "yes") {
    const own = ownLimit(recall, model, i, reading, parsed), limit = own && limitSpan(code, ident, from);
    if (limit) return { ...span("inclusive", limit.start, limit.end), ...(NOUN[own.kind] ? { noun: NOUN[own.kind] } : {}) };
    const hit = listed(recall, ident, from, kind);
    if (hit) return hit;
    const all = written().filter((m) => inRange(i, m[1], m[3]));
    const range = firstFrom(all, from);
    if (range) return rangeSpan("range", code, range);
    for (const p of mine().concat(reading?.products ?? [])) for (const r of p.ranges ?? []) {
      if (!r || typeof r !== "object" || !inRange(i, String(r.from ?? ""), String(r.to ?? ""))) continue;
      const at = readingRange(code, r);
      if (at) return span("range", ...at);
    }
    const every = firstFrom(code.matchAll(ALL), from);
    if (every) return span("all", every.index, toSentenceEnd(code, every.index, every.index + every[0].length - (every[1] ?? "").length));
    const word = firstFrom(code.matchAll(/(?<![A-Za-z])all(?![A-Za-z])/giu), from);      // "Lots: All"
    return word ? span("all", word.index, word.index + 3) : null;
  }
  if (answer === "check") {
    const on = onListIf(parsed, model, ident, kind) ?? (parsed.flags.length && reading && mine().some((p) => p.condition && (p.ids ?? []).some((x) => norm(String(x)) === i)) ? { how: "condition" } : null);
    if (on?.how === "limit") {
      const at = limitSpan(code, ident, from);
      if (at) return limited(span("condition", at.start, toSentenceEnd(code, at.start, at.end)), code, model, ident, parsed);
    }
    // a limit something else in its clause narrows ("except units already corrected"): the whole clause
    const narrowed = (blocksFor(parsed, model).mine ?? []).some((x) => x.limits.some((l) => l.value === i && l.qualified)) && limitSpan(code, ident, from);
    if (narrowed) {
      const start = Math.max(code.lastIndexOf("\n", narrowed.start - 1), code.lastIndexOf(";", narrowed.start - 1)) + 1;
      const lead = code.slice(start, narrowed.start).match(/^\s*/u)[0].length;
      return span("condition", start + lead, toSentenceEnd(code, start + lead, narrowed.end));
    }
    if (on?.how === "groups") {
      const [a, z] = on.range, m = written().find((r) => norm(r[1]) === norm(a) && norm(r[3]) === norm(z));
      if (m) return { ...rangeSpan("groups", code, m), range: { from: a, to: z } };
    }
    const found = limited(undecided(recall, model, ident, reading, parsed, from, written, mine), code, model, ident, parsed);
    if (on && found?.kind === "condition") {
      const hit = listed(recall, ident, from, kind);
      return { ...found, listed: true, ...(hit ? { noun: noun(recall, hit.start) } : {}) };
    }
    if (found?.kind === "elsewhere") return { ...found, under: under(parsed, i) };
    if (noUnits(parsed) && !reading?.products?.some((p) => (p.ids ?? []).length || (p.ranges ?? []).length) && (!found || found.kind === "model" || (gtinOk(i) && ["text", "within"].includes(found.kind)))) return unitless(recall, model, ident) ?? found;
    return found;
  }
  const near = firstFrom(written().filter((m) => computable(m[1], m[3])), from);
  if (near) return rangeSpan("outside", code, near);
  // a range written another way ("A305BP8842 - A305BP8847"), which the model's reading gave
  for (const p of mine().concat(reading?.products ?? [])) for (const r of p.ranges ?? []) {
    if (!r || typeof r !== "object" || !computable(String(r.from ?? ""), String(r.to ?? ""))) continue;
    const at = readingRange(code, r);
    if (at) return span("outside", ...at);
  }
  return nearest(recall, model, ident, reading, parsed, from);
}

function nearest(recall, model, ident, reading, parsed, from) {
  const { first, shapes } = once(parsed, "ids of " + model, () => {
    const ids = parsed.flags.length && reading?.short
      ? productsFor(reading, recall, model, parsed).flatMap((p) => (p.ids ?? []).map((x) => norm(String(x))))
      : (blocksFor(parsed, model).mine ?? []).flatMap((x) => [...x.ids]);
    const shapes = new Map();
    for (const x of ids) if (/\d/u.test(x)) {
      const form = each(x);
      if (!shapes.has(form)) shapes.set(form, []);
      shapes.get(form).push(x);
    }
    return { first: ids.find((x) => /\d/u.test(x)), shapes };
  });
  const i = norm(ident);
  let below = null, above = null;
  for (const x of shapes.get(each(i)) ?? []) {
    if (x < i && (below === null || x > below)) below = x;
    if (x > i && (above === null || x < above)) above = x;
  }
  const near = closer(i, below, above);
  const at = (near ?? first) && listed(recall, near ?? first, from, null, blocksFor(parsed, model).groups);
  return at && span(near ? "nearest" : "list", at.start, at.end);
}

const common = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
const split = (s) => /^(.*?)(\d*)$/u.exec(s);
const tail = (s) => BigInt(split(s)[2] || "0");

function closer(i, below, above) {
  if (below === null || above === null) return below ?? above;
  const a = split(below)[1] === split(i)[1], z = split(above)[1] === split(i)[1];
  if (a !== z) return a ? below : above;
  if (!a) return common(i, below) >= common(i, above) ? below : above;
  return tail(i) - tail(below) <= tail(above) - tail(i) ? below : above;
}

function undecided(recall, model, ident, reading, parsed, from, written, mine) {
  const { code } = recall, i = norm(ident);
  const part = once(recall, "part", () => PART.exec(code.slice(0, 5000)));
  if (part) return span("part", part.index, toSentenceEnd(code, part.index, part.index + part[0].length));
  const between = firstFrom(written().filter((m) => m[2] !== "to" && inRange(i, m[1], m[3])), from);
  if (between) return rangeSpan("condition", code, between);
  for (const p of mine()) if (p.condition) {
    const at = find(code, p.condition, from) ?? find(code, p.condition.slice(0, 60), from);
    if (at) return span("condition", ...at);
  }
  for (const m of code.matchAll(LABEL)) {
    if (m.index < from || !(m.groups.version || m.groups.date)) continue;
    return span("condition", m.index, toSentenceEnd(code, m.index, m.index + m[0].length));
  }
  for (const m of code.matchAll(ALL)) if (m.index >= from && QUALIFIER.test(m[1] ?? "")) return span("condition", m.index, m.index + m[0].length);
  const version = versionWords(recall.desc);
  if (version) return { ...span("condition", version.index, version.index + version[0].length), in: "product" };
  const odd = firstFrom(written().filter((m) => !computable(m[1], m[3])), from);
  if (odd) return rangeSpan("condition", code, odd);
  for (const p of mine()) for (const r of p.ranges ?? []) {
    if (!r || typeof r !== "object" || computable(String(r.from ?? ""), String(r.to ?? ""))) continue;
    const at = readingRange(code, r);
    if (at) return span("condition", ...at);
  }
  const hit = listed(recall, ident, 0);
  if (hit && !isLimit(code, hit)) return span(another(recall, model, ident, reading, parsed, mine) ? "elsewhere" : longer(code, hit) ? "within" : "text", hit.start, hit.end);
  for (const pattern of [CONDITION, NOTE]) {
    const m = new RegExp(pattern.source, "giu");
    m.lastIndex = from;
    const found = m.exec(code);
    if (found) return span("condition", found.index, toSentenceEnd(code, found.index, found.index + found[0].length));
  }
  for (const p of reading?.products ?? []) if (p.condition) {
    const at = find(code, p.condition) ?? find(code, p.condition.slice(0, 60));
    if (at) return span("condition", ...at);
  }
  const named = new RegExp(`(?<![A-Za-z0-9])${escape(model)}(?![A-Za-z0-9])`, "iu").exec(code);
  return named ? span("model", named.index, named.index + named[0].length) : null;
}

/** The product a block of the recall's text is about: its first code that isn't one of its lots or serials. */
function under(parsed, i) {
  const x = parsed.blocks.find((b) => b.ids.has(i));
  if (x?.group) return x.group.model;
  return x ? tokens(x.text.replace(/\b(?:head|model|udi|id|date|version):/gu, " ")).find((t) => /\d/u.test(t) && t.length >= 4 && !x.ids.has(norm(t)) && !gtinOk(t)) ?? null : null;
}

/**
 * A recall whose text names the product and no unit: its first line that holds a code (the product's UDI), or the
 * model in its product description, so the answer still shows the recall's own words.
 */
function unitless(recall, model, ident) {
  const { code } = recall, i = norm(ident);
  const own = i.length >= 8 ? new RegExp(`(?<![A-Za-z0-9])0*${escape(i)}(?![A-Za-z0-9])`, "iu").exec(code) : null;
  if (own) return span("noids", own.index, own.index + own[0].length);
  const line = /[^\n]*\d[^\n]*/u.exec(code);
  if (line && line[0].trim()) return span("noids", line.index + line[0].length - line[0].trimStart().length, line.index + line[0].trimEnd().length);
  const named = new RegExp(`(?<![A-Za-z0-9])${escape(model)}(?![A-Za-z0-9])`, "iu").exec(recall.desc);
  return named ? { ...span("noids", named.index, named.index + named[0].length), in: "product" } : null;
}

function another(recall, model, ident, reading, parsed, mine) {
  const i = norm(ident), own = mine();
  if (reading?.products.some((p) => !own.includes(p) && (p.ids ?? []).some((x) => norm(String(x)) === i))) return true;
  const blocks = blocksFor(parsed, model).mine;
  return Boolean(blocks) && parsed.blocks.some((x) => !blocks.includes(x) && x.ids.has(i));
}

const longer = (code, { start, end }) => /[A-Za-z0-9][-./]?$/u.test(code.slice(Math.max(0, start - 2), start)) || /^[-./]?[A-Za-z0-9]/u.test(code.slice(end, end + 2));

function noun(recall, at) {
  const { code } = recall, before = code.slice(Math.max(0, at - 6), at);
  if (/\(10\)\s*$/u.test(before)) return "Lot";
  if (/\(21\)\s*$/u.test(before)) return "Serial";
  const labels = once(recall, "id labels", () => [...code.matchAll(LABEL)]
    .filter((m) => m.groups.id && (/(?:[:#]|numbers?|nos?\.?|codes?)\s*$/iu.test(m[0]) || /(?:^|\n)[ \t]*$/u.test(code.slice(Math.max(0, m.index - 40), m.index))))
    .map((m) => [m.index, /^(?:\S+\s+)?(?:lots?|batch)/iu.test(m.groups.id) && !/serial|s\/n/iu.test(m.groups.id)]));
  let lo = 0, hi = labels.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (labels[mid][0] < at) lo = mid + 1; else hi = mid; }
  return lo && labels[lo - 1][1] ? "Lot" : "Serial";
}

const LIMIT = /(≤|<=|=<|≥|>=|=>|<|>|(?:less|lower|greater|higher) than(?: or equal to)?)\s*:?\s*(\d[\d,]*)(?![\d,]*(?:[A-Za-z]|[.\-/][A-Za-z0-9]))/giu;
const OPS = { "≤": "<=", "<=": "<=", "=<": "<=", "≥": ">=", ">=": ">=", "=>": ">=", "<": "<", ">": ">" };

function limitsIn(text) {
  return [...text.matchAll(LIMIT)].map((m) => {
    const word = m[1].toLowerCase();
    const op = OPS[word] ?? `${/^(?:less|lower)/.test(word) ? "<" : ">"}${word.endsWith("equal to") ? "=" : ""}`;
    return { op, value: m[2].replace(/,/g, ""), at: m.index, end: m.index + m[0].length };
  });
}

const isLimit = (code, at) => [...code.matchAll(LIMIT)].some((m) => m.index + m[0].length === at.end);

const same = (a, b) => a.op === b.op && a.value === b.value;

function limited(found, code, model, ident, parsed) {
  if (found?.kind !== "condition" || found.in || !/^\d+$/.test(ident.trim())) return found;
  const condition = code.slice(found.start, found.end), said = limitsIn(condition);
  if (said.length !== 1 || /[\p{L}\p{N}]/u.test(condition.slice(said[0].end))) return found;
  const [{ op, value, at }] = said, lead = code.slice(Math.max(code.lastIndexOf("\n", found.start - 1) + 1, found.start - 80), found.start + at);
  if (!/serial|s\/n/iu.test(lead) || /(?<![A-Za-z])not\s*$/iu.test(lead)) return found;
  const own = (blocksFor(parsed, model).mine ?? []).flatMap((x) => limitsIn(x.text));
  if (own.some((l) => !same(l, said[0]))) return found;
  const unit = BigInt(ident.trim()), limit = BigInt(value);
  const side = unit < limit ? "below" : unit > limit ? "above" : "at";
  const covers = { "<": side === "below", "<=": side !== "above", ">": side === "above", ">=": side !== "below" }[op];
  return { ...found, limit: { op, value, side, covers } };
}

let counted = { code: null, breaks: [] };

function lineBreaks(code) {
  if (counted.code !== code) {
    const breaks = [];
    for (let k = code.indexOf("\n"); k >= 0; k = code.indexOf("\n", k + 1)) breaks.push(k);
    counted = { code, breaks };
  }
  return counted.breaks;
}

/** The line a span is on, and the words around it when the line is long: { line, lines, text, from, to }. */
export function excerpt(code, start, end, room = 70) {
  let a = code.lastIndexOf("\n", start - 1) + 1, z = code.indexOf("\n", end);
  if (z < 0) z = code.length;
  const breaks = lineBreaks(code), lines = breaks.length + 1;
  let line = 0, hi = breaks.length;
  while (line < hi) { const mid = (line + hi) >> 1; if (breaks[mid] < start) line = mid + 1; else hi = mid; }
  line++;
  let before = "", after = "";
  if (start - a > room) { a = code.indexOf(" ", start - room) + 1 || start - room; if (a > start) a = start; before = "… "; }
  if (z - end > room) { z = code.lastIndexOf(" ", end + room); if (z < end) z = end + room; after = " …"; }
  const text = before + code.slice(a, z).replace(/\r/g, "") + after;
  return { line, lines, text, from: before.length + start - a, to: before.length + end - a };
}
