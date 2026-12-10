// A limit a product's lot or serial clause sets: "Lot/Serial Number: Greater than or equal to 8104548", "ALL LOT
// NUMBERS LESS THAN OR EQUAL TO 22GASN045", "All lots including and manufactured after 24F0077CA". The lot or serial
// written as a limit the words include is on the recall whatever order the maker numbers in; every other one against
// the limit still needs a person, and so does the limit itself when its words exclude it or something else limits it.
// A limit is read only inside a product's own lot or serial clause, as part of that product's decision.
import { idKind, norm } from "./parse.js";

const INCLUSIVE = String.raw`(?:greater|more|higher|less|lower|fewer)\s+than\s+or\s+equal\s+to|[≥≤]|>=|<=|=>|=<|up\s+to\s+and\s+including|including\s+and\s+(?:\w+\s+){0,2}?(?:after|before|later\s+than|earlier\s+than|prior\s+to|above|below)`;
const STRICT = String.raw`(?:greater|more|higher|less|lower|fewer)\s+than(?!\s+or\s+equal)|[<>](?!=)`;
const TOKEN = String.raw`[A-Za-z0-9](?:[A-Za-z0-9\-./]*[A-Za-z0-9])?`;
const LIMIT = String.raw`(?<![A-Za-z0-9])(?:(?<inclusive>${INCLUSIVE})|(?<strict>${STRICT}))\s*:?\s*(?<value>${TOKEN})(?![A-Za-z0-9\-./])`;

/** Every limit written in a piece of text: [{ value, inclusive, index, end }], value the whole token after the words. */
export function limitsIn(text) {
  return [...text.matchAll(new RegExp(LIMIT, "giu"))]
    .filter((m) => /\d/u.test(m.groups.value) && !/(?<![A-Za-z])not\s*$/iu.test(text.slice(Math.max(0, m.index - 6), m.index)))
    .map((m) => ({ value: norm(m.groups.value), inclusive: Boolean(m.groups.inclusive), index: m.index, end: m.index + m[0].length }));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const NOUN = String.raw`(?:lots?|serials?|batch(?:es)?|s/n)(?:\s*/\s*(?:lots?|serials?))?(?:\s+(?:numbers?|nos?\.?|codes?))?`;
const LEAD = new RegExp(String.raw`^\s*(?:all\s+(?:of\s+)?(?:the\s+)?)?(?<noun>${NOUN})?\s*[:#]?\s*`, "iu");
const LABEL_BEFORE = new RegExp(String.raw`(?<noun>${NOUN})\s*[:#]?\s*$`, "iu");

/**
 * A model's reading gives a product's condition in the recall's words. When those words are nothing but one limit on
 * the product's lots or serials, that limit: { value, inclusive, kind }. The words name the lots or serials, or the
 * text writes them right after a lot or serial label on the same line; anything else isn't a lot or serial clause,
 * and gives null.
 */
export function soleLimit(condition, code) {
  const words = String(condition ?? "").trim();
  const lead = LEAD.exec(words), rest = words.slice(lead[0].length).replace(/[.;,]+$/u, "");
  const found = limitsIn(rest);
  if (found.length !== 1 || found[0].index !== 0 || found[0].end !== rest.length) return null;
  let kind = lead.groups.noun ? idKind(lead.groups.noun) : null;
  if (!kind) {
    const at = code.search(new RegExp(words.split(/\s+/u).map(escape).join("\\s+"), "iu"));
    const label = at >= 0 ? LABEL_BEFORE.exec(code.slice(code.lastIndexOf("\n", at - 1) + 1, at)) : null;
    kind = label ? idKind(label.groups.noun) : null;
  }
  return kind && kind !== "unknown" ? { value: found[0].value, inclusive: found[0].inclusive, kind } : null;
}

/** Where a limit on this id is written: { start, end }, the first at or after `from`, else the first anywhere. */
export function limitSpan(code, ident, from = 0) {
  const i = norm(ident), all = limitsIn(code).filter((l) => l.value === i);
  const at = all.find((l) => l.index >= from) ?? all[0];
  return at ? { start: at.index, end: at.end } : null;
}
