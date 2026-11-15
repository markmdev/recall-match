// "Try to catch it out": any recall, a device of the judge's own, and the matcher's answer with the recall's line.
import { ask } from "../check/check.js";
import { has } from "../matcher/parse.js";
import { brief, recalls, textOf } from "./recalls.js";

// Three texts of different kinds from the shipped recalls, each with a serial the recall names and one it doesn't.
export const EXAMPLES = [
  { title: "A range", recall: "Z-3264-2026", model: "PRO+", serials: ["A305BP8847", "A305BP8848"], says: "The list is two serials with a dash between them. 8847 is the last one in it, 8848 the first one out." },
  { title: "A hyphen that belongs to the number", recall: "Z-2207-2026", model: "Atlan A350", serials: ["ASSH-0234", "ASSH0234", "ASSH-0239"], says: "The hyphen is part of each serial here, not a range. A list that writes it without the hyphen means the same unit." },
  { title: "A condition, not a list", recall: "Z-0190-2027", model: "ABL90 FLEX", serials: ["754R0312N008"], says: "The recall covers a software version, so no serial can settle it. Someone has to look at the unit." },
];

/** The models a recall's product text names after a label, to offer under the form. */
export function modelsNamed(product) {
  const found = new Set();
  for (const m of product.matchAll(/(?:Model(?:\s*\/\s*Catalog)?(?:\s+(?:Numbers?|Nos?\.?|#))?|Catalog\s+(?:Numbers?|Nos?\.?)|Part\s+(?:Numbers?|Nos?\.?)|REF)\s*[:.]?\s+([A-Z0-9][A-Za-z0-9+\-./]{2,24})/g)) {
    const model = m[1].replace(/[.,;]+$/, "");
    if (/\d/.test(model)) found.add(model);
  }
  return [...found].slice(0, 8);
}

export async function recallForForm(number) {
  const r = recalls().get(number);
  if (!r) return null;
  const text = await textOf(number);
  return { ...brief(r), product: r.product, reason: r.reason, models: modelsNamed(r.product), text: text.code.slice(0, 1500), chars: text.code.length, lines: text.code.split("\n").length };
}

/** number: a recall. model: as the recall writes it. serials: the judge's own. */
export async function catchOut({ number, model, serials }) {
  const r = recalls().get(number);
  if (!r) return { error: "No recall with that number in the last 12 months." };
  const text = await textOf(number);
  model = String(model ?? "").trim();
  const ids = [...new Set((serials ?? []).map((s) => String(s).trim()).filter(Boolean))].slice(0, 20);
  if (!model || !ids.length) return { error: "Give a model and at least one serial or lot number." };
  return {
    recall: brief(r),
    named: has(r.product + " " + text.code, model),
    chars: text.code.length,
    answers: ask(r, text, model, ids.map((serial) => ({ serial }))).map((a) => ({ serial: a.unit.serial, answer: a.answer, by: a.by, quote: a.quote })),
  };
}
