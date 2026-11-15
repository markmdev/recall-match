// A model's reading of a recall's lot and serial text, for the texts code says it can't read: the request it is
// given, and what is kept of its answer. Who the model is and how it is called is the caller's: a script at build
// time for the recalls that ship with the app, Atlassian's hosted model for the ones that come later.
import { shape } from "./parse.js";

const PROMPT = `You read the "code information" field of one FDA medical device recall and say which units it covers.

Return only JSON, no prose, in this form:
{"products": [{"models": [], "all": false, "ids": [], "ranges": [], "condition": ""}]}

- One entry for each product that has its own lots or serials. Models that share one list go in one entry.
- "models": every model, catalog, REF, part, item or product number of that product, exactly as written. When the code text names none, take them from the product description.
- "ids": each affected lot, batch, serial or system ID exactly as written, one string each. Never a UDI-DI or GTIN, a date, a catalog number, a document number or a software version.
- "ranges": for "A to B" or "A through B", {"from": "A", "to": "B"}, as written. A hyphen inside one id is not a range.
- "all": true only when every lot or serial of the product is covered, with no condition.
- "condition": when coverage depends on something that is not a list or range of lots or serials (a software version, manufacture or expiry dates, "and lower", a wildcard pattern, "see attachment", nothing stated at all), quote the words. Otherwise "".
- Where the text shows "[... N more like these ...]", a long list was shortened for you: give only the ids you can see.

Product description:
<description>
{desc}
</description>

Code information:
<code>
{code}
</code>`;
const WHOLE = 60000;      // a text up to this many characters is sent whole

/** Long runs of look-alike ids are cut to their first and last few, so the text's structure fits in one request. */
function shorten(code) {
  const out = [];
  let run = [];
  const core = (piece) => piece.replace(/^[.,;:()]+|[.,;:()]+$/g, "");
  const flush = () => {
    if (run.length > 12) out.push(...run.slice(0, 4), ` [... ${run.length - 6} more like these ...] `, ...run.slice(-2));
    else out.push(...run);
    run = [];
  };
  for (const piece of code.split(/([\s,;]+)/u)) {
    const t = core(piece);
    if (!piece.replace(/^[ ,;\n\t]+|[ ,;\n\t]+$/g, "")) { (run.length ? run : out).push(piece); continue; }
    const idLike = /\d/u.test(t) && !/[a-z]{3,}/.test(t);
    if (idLike && (!run.length || shape(t) === shape(core(run[0])))) run.push(piece);
    else {
      flush();
      (idLike ? run : out).push(piece);
    }
  }
  flush();
  return out.join("");
}

/**
 * recall: { code, desc }. whole: the longest text sent as it is; a caller whose model may answer less sets it lower.
 * Returns the request to send, and whether the text went whole.
 */
export function request(recall, whole = WHOLE) {
  const short = recall.code.length <= whole;
  return { short, prompt: PROMPT.replace("{desc}", () => recall.desc.slice(0, 3000)).replace("{code}", () => (short ? recall.code : shorten(recall.code).slice(0, WHOLE))) };
}

/** The JSON object an answer opens with, whatever words follow it. */
function firstJson(text) {
  const a = text.indexOf("{");
  for (let z = text.lastIndexOf("}"); z > a; z = text.lastIndexOf("}", z - 1)) {
    try { return JSON.parse(text.slice(a, z + 1)); } catch { /* a shorter slice may be the object */ }
  }
  throw new Error("no JSON in the answer");
}

/**
 * What is kept of a model's answer: { products, short, dropped }. An id it returns counts only if it is written
 * in the recall's text; `dropped` says how many were not. Throws when the answer holds no reading.
 */
export function reading(answer, recall, short) {
  const { products } = firstJson(answer);
  if (!Array.isArray(products)) throw new Error("no products in the answer");
  const low = recall.code.toLowerCase();
  let dropped = 0;
  for (const p of products) {
    const kept = (p.ids ?? []).filter((i) => typeof i === "string" && low.includes(i.trim().toLowerCase()));
    dropped += (p.ids ?? []).length - kept.length;
    p.ids = kept;
  }
  return { products, short, dropped };
}
