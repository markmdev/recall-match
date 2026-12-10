// A limit the recall's words include: "greater than or equal to 8104548", "≤ 22GASN045", "all lots including and
// manufactured after 24F0077CA". The lot or serial written as such a limit is on the recall whatever order the maker
// numbers in, so it needs no person; every other lot or serial against the limit still does.
import { CONDITION, LABEL, has, norm } from "./parse.js";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const WORDS = String.raw`(?:(?:greater|more|higher|less|lower|fewer)\s+than\s+or\s+equal\s+to|[≥≤]|>=|<=|=>|=<|(?:up\s+to\s+and\s+)?including(?:\s+and\s+(?:\w+\s+){0,2}?(?:after|before|later\s+than|earlier\s+than|prior\s+to|above|below))?)`;

/** The paragraph around `at`: from the blank line before it to the blank line after. */
function paragraph(code, at) {
  const a = code.lastIndexOf("\n\n", at), z = code.indexOf("\n\n", at);
  return [a < 0 ? 0 : a + 2, z < 0 ? code.length : z];
}

/**
 * recall: { code, desc }. Where the unit's id stands as an inclusive limit for this model: { start, end } spanning the
 * words and the id, or null. The limit counts only when its paragraph names the model and no other paragraph does
 * (or the text has one paragraph, and the description names the model), and nothing else in its sentence limits it.
 */
export function inclusive(recall, model, ident) {
  const { code, desc } = recall, i = norm(ident);
  if (i.length < 3 || !code.toUpperCase().includes(i)) return null;
  const at = new RegExp(String.raw`(?<![A-Za-z0-9])${WORDS}\s*:?\s*0*(${escape(i)})(?![A-Za-z0-9])`, "giu");
  for (const m of code.matchAll(at)) {
    if (/(?<![A-Za-z])not\s*$/iu.test(code.slice(Math.max(0, m.index - 6), m.index))) continue;
    const [from, to] = paragraph(code, m.index), own = code.slice(from, to);
    const naming = code.split(/\n\s*\n/u).filter((p) => has(p, model)).length;
    if (!(has(own, model) && naming === 1) && !(naming === 0 && from === 0 && to === code.length && has(desc, model))) continue;
    const start = Math.max(from, code.lastIndexOf(";", m.index) + 1), end = Math.min(to, ...[code.indexOf(";", m.index), code.indexOf(".\n", m.index)].filter((k) => k >= 0), to);
    const rest = (code.slice(start, m.index) + " " + code.slice(m.index + m[0].length, end)).replace(/(?:lot|serial)s?\s*(?:numbers?|nos?\.?)?\s*:/giu, " ");
    if (CONDITION.test(rest) || [...rest.matchAll(LABEL)].some((l) => l.groups.date || l.groups.version)) continue;
    return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}
