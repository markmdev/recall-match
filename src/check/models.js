import { LABEL, gtinOk, isDate, tokens } from "../matcher/parse.js";

const NUMBER = /(?<![A-Za-z0-9])(?:product|item|kit|material)\s+(?:numbers?|nos?\.?)(?:\s*\/\s*sku)?\s*[:#]?(?=\s)/giu;
const MEASURE = /^\d+(?:\.\d+)?(?:ml|mm|cm|fr|ft|in|g|kg|l|mg)$/iu;

/** The models a recall names, to offer under the form: after a model label in its product text or the top of its list, else a code in its product's name, else its product's first word. */
export function modelsNamed(product, code = "") {
  const found = new Set();
  const text = product + "\n" + code.slice(0, 3000);
  const labels = [...text.matchAll(LABEL)].filter((m) => m.groups.model).concat([...text.matchAll(NUMBER)]).sort((a, b) => a.index - b.index);
  for (const m of labels) {
    if (/[A-Za-z]$/u.test(m[0]) && /\d/u.test(text[m.index + m[0].length])) continue;
    const value = text.slice(m.index + m[0].length).split(/[;\n]|,\s*(?![A-Z0-9]{1,4}(?:[,;\n]|$))/u)[0];
    for (const t of tokens(value.replace(/^\s*(?:\(\d{1,2}\)|\d{1,2}[.)])\s+/u, "")).slice(0, 3))
      if (/\d/.test(t) && (t.length >= 3 || /[A-Za-z]/.test(t)) && !/[()]/u.test(t) && !MEASURE.test(t) && !gtinOk(t) && !isDate(t)) found.add(t);
  }
  if (!found.size) for (const t of tokens(product.split(/[;\n]/u)[0])) if (/\d/.test(t) && /[A-Za-z]/.test(t) && t.length >= 3) { found.add(t); break; }
  if (!found.size) { const word = /[A-Za-z][A-Za-z\-]{2,}/u.exec(product.replace(/^\s*(?:brand\s+name|product\s+name)\s*:\s*/iu, "")); if (word) found.add(word[0]); }
  return [...found].slice(0, 8);
}
