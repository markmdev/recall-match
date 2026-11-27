// The recall's own words for an answer: where in its lot and serial text the unit is named, or the words that
// leave it undecided, or the list it falls outside. A span of the text, so the screen can show the line and
// highlight the unit in it.
import { ALL, CONDITION, DASH, LABEL, NOTE, PART, QUALIFIER, RANGE, bare, blocksFor, computable, dashRange, has, inRange, norm, once, versionWords } from "./parse.js";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const span = (kind, start, end) => ({ kind, start, end });
/** A range as matched, without the full stop that ends its sentence. */
const rangeSpan = (kind, code, m) => span(kind, m.index, m.index + m[0].replace(/[.,;]+$/, "").length);

/** Where the model's own part of the text starts: its first mention, or the top when the text never names it. */
function modelStart(code, model) {
  const m = new RegExp(`(?<![A-Za-z0-9])${escape(model)}(?![A-Za-z0-9])`, "iu").exec(code);
  return m ? m.index : 0;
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

/** The id as the text writes it: the same, with other leading zeros, or with other punctuation inside. */
function listed(code, ident, from) {
  const i = norm(ident);
  const plain = new RegExp(`(?<![A-Za-z0-9])0*${escape(i)}(?![A-Za-z0-9])`, "giu");
  let m = firstFrom(code.matchAll(plain), from);
  if (!m && bare(i).length >= 4) {
    const loose = new RegExp(`(?<![A-Za-z0-9])0*${[...bare(i)].map(escape).join("[^A-Za-z0-9\\s,;]?")}(?![A-Za-z0-9])`, "giu");
    m = firstFrom(code.matchAll(loose), from);
  }
  if (!m && i.length >= 5) {      // inside a longer code, as a serial is inside a full UDI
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

const mine = (reading, model) => (reading?.products ?? []).filter((p) => (p.models ?? []).some((m) => has(String(m), model) || has(model, String(m))));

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
 */
export function quote(recall, model, ident, answer, reading, parsed) {
  const { code } = recall, from = once(recall, "start of " + model, () => modelStart(code, model)), i = norm(ident);
  const written = () => once(recall, "ranges", () => ranges(code));
  if (answer === "yes") {
    const hit = listed(code, ident, from);
    if (hit) return hit;
    const all = written().filter((m) => inRange(i, m[1], m[3]));
    const range = firstFrom(all, from);
    if (range) return rangeSpan("range", code, range);
    for (const p of mine(reading, model).concat(reading?.products ?? [])) for (const r of p.ranges ?? []) {
      if (!r || typeof r !== "object" || !inRange(i, String(r.from ?? ""), String(r.to ?? ""))) continue;
      const at = readingRange(code, r);
      if (at) return span("range", ...at);
    }
    const every = firstFrom(code.matchAll(ALL), from);
    if (every) return span("all", every.index, toSentenceEnd(code, every.index, every.index + every[0].length - (every[1] ?? "").length));
    const word = firstFrom(code.matchAll(/(?<![A-Za-z])all(?![A-Za-z])/giu), from);      // "Lots: All"
    return word ? span("all", word.index, word.index + 3) : null;
  }
  if (answer === "check") return limited(undecided(recall, model, ident, reading, from, written), code, model, ident, parsed);
  const near = firstFrom(written().filter((m) => computable(m[1], m[3])), from);
  if (near) return rangeSpan("outside", code, near);
  // a range written another way ("A305BP8842 - A305BP8847"), which the model's reading gave
  for (const p of mine(reading, model).concat(reading?.products ?? [])) for (const r of p.ranges ?? []) {
    if (!r || typeof r !== "object" || !computable(String(r.from ?? ""), String(r.to ?? ""))) continue;
    const at = readingRange(code, r);
    if (at) return span("outside", ...at);
  }
  return null;
}

function undecided(recall, model, ident, reading, from, written) {
  const { code } = recall, i = norm(ident);
  const part = once(recall, "part", () => PART.exec(code.slice(0, 5000)));
  if (part) return span("part", part.index, toSentenceEnd(code, part.index, part.index + part[0].length));
  const between = firstFrom(written().filter((m) => m[2] !== "to" && inRange(i, m[1], m[3])), from);
  if (between) return rangeSpan("condition", code, between);
  for (const p of mine(reading, model)) if (p.condition) {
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
  const elsewhere = listed(code, ident, 0);
  if (elsewhere && !isLimit(code, elsewhere)) return span("elsewhere", elsewhere.start, elsewhere.end);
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

/** The line a span is on, and the words around it when the line is long: { line, lines, text, from, to }. */
export function excerpt(code, start, end, room = 70) {
  let a = code.lastIndexOf("\n", start - 1) + 1, z = code.indexOf("\n", end);
  if (z < 0) z = code.length;
  let line = 1, lines = 1;
  for (let k = code.indexOf("\n"); k >= 0; k = code.indexOf("\n", k + 1)) { lines++; if (k < start) line++; }
  let before = "", after = "";
  if (start - a > room) { a = code.indexOf(" ", start - room) + 1 || start - room; if (a > start) a = start; before = "… "; }
  if (z - end > room) { z = code.lastIndexOf(" ", end + room); if (z < end) z = end + room; after = " …"; }
  const text = before + code.slice(a, z).replace(/\r/g, "") + after;
  return { line, lines, text, from: before.length + start - a, to: before.length + end - a };
}
