import { UNKNOWN } from "../check/words.js";
import { listedIn } from "./decide.js";
import { DASH, RANGE, barcode, bare, computable, dashRange, each, idKinds, inRange, isDate, norm } from "./parse.js";

const LABELS = /(?<![A-Za-z0-9])(?:s\/n|sn|serials?|lots?|batch)(?=[\s:#])\s*(?:(?:numbers?|nos?\.?|#)(?![A-Za-z0-9]))?\s*[:#]?/giu;
const RECALL_NUMBER = /^Z-\d{4}-\d{4}$/iu;

export function serialsIn(text) {
  const serials = [], words = [];
  const parts = text.replace(LABELS, " ").match(/\(01\)\s*\d{12,14}(?:\s*\((?!01\))\d{2,4}\)\s*[^(\s,;]+)+|[^\s,;]+/gu);
  for (const typed of new Set(parts)) {
    if (UNKNOWN.test(typed)) continue;
    const read = barcode(typed);
    if (read) serials.push({ typed, ids: [read.serial, read.lot].filter(Boolean) });
    else if (/\d/u.test(typed) && !RECALL_NUMBER.test(typed) && !isDate(typed)) serials.push({ typed, ids: [typed] });
    else words.push(typed);
  }
  return { serials, words };
}

// WHY: a barcode without brackets runs its product code, dates and serial together.
const STARTS = /(?:^|[^A-Za-z0-9])(?:01\d{14}(?:1[1-7]\d{6})*(?:21|10))?0*$/u;

export function candidates(serials) {
  const ids = [...new Set(serials.flatMap((s) => s.ids).map(bare).filter(Boolean))].sort((a, b) => b.length - a.length);
  const alternatives = ids.map((id) => [...id].join("[^A-Za-z0-9\\s,;]*"));
  const pattern = alternatives.length && new RegExp("(?:" + alternatives.join("|") + ")(?![A-Za-z0-9])", "gi");
  return (text, ranges) => {
    const written = new Set();
    if (pattern) for (const m of text.code.matchAll(pattern)) {
      if (STARTS.test(text.code.slice(Math.max(0, m.index - 60), m.index))) written.add(bare(m[0]));
      if (written.size === ids.length) break;
    }
    return serials.filter((s) => s.ids.some((id) => written.has(bare(id)) || holds(ranges, id)));
  };
}

const VERSION = /^\d+(?:\.\d+)+\.?$/u;

export function rangesOf(text) {
  const { code } = text, out = [];
  // WHY: the plain tests come first because the patterns are slow, and few of the recalls' 43 million characters hold a range.
  if (/\s(?:to|through|thru|[-–—])\s/iu.test(code)) for (const m of code.matchAll(RANGE)) out.push([m[1], m[3]]);
  if (/[-–]/u.test(code)) for (const m of code.matchAll(DASH)) if (dashRange(m[1], m[3])) out.push([m[1], m[3]]);
  out.push(...readRanges(text));
  return out.filter((ends) => ends.every((end) => /\d/u.test(end) && !VERSION.test(end) && !isDate(end)));
}

const readRanges = (text) => (text.reading?.products ?? []).flatMap((p) => (p.ranges ?? []).map((r) => [String(r?.from ?? ""), String(r?.to ?? "")]));
const holds = (ranges, id) => ranges.some(([a, z]) => inRange(id, a, z) || (bare(id).length >= 5 && !computable(a, z) && each(norm(id)) === each(norm(a))));

export function namesUnit(id, parsed, text) {
  const i = norm(id);
  return parsed.blocks.some((b) => idKinds(b, i).length || holds(b.ranges, id) || holds(b.maybe, id))
    || text.reading?.products?.some((p) => p.ids?.some((x) => norm(String(x)) === i))
    || holds(readRanges(text), id)
    || (bare(id).length >= 5 && listedIn(text, id));
}
