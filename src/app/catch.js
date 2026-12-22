// "Check a serial": any recall, a device of the judge's own, and the matcher's answer with the recall's line.
import { ask, elsewhere } from "../check/check.js";
import { modelsNamed } from "../check/models.js";
import { listedIn } from "../matcher/decide.js";
import { candidates, namesUnit, rangesOf, serialsIn } from "../matcher/find.js";
import { has, parse } from "../matcher/parse.js";
import { excerpt } from "../matcher/quote.js";
import { allTexts, brief, recalls, search, textOf } from "./recalls.js";

// Three texts of different kinds from the shipped recalls, each with a serial the recall names and one it doesn't.
export const EXAMPLES = [
  { title: "A range", recall: "Z-3264-2026", model: "PRO+", serials: ["A305BP8847", "A305BP8848"], says: "The list is two serials with a dash between them. 8847 is the last one in it, 8848 the first one out." },
  { title: "A hyphen that belongs to the number", recall: "Z-2207-2026", model: "Atlan A350", serials: ["ASSH-0234", "ASSH0234", "ASSH-0255"], says: "The hyphen is part of each serial here, not a range. A list that writes it without the hyphen means the same unit." },
  { title: "A condition, not a list", recall: "Z-0190-2027", model: "ABL90 FLEX", serials: ["754R0312N008"], says: "The recall covers a software version, so no serial can settle it. Someone has to look at the unit." },
];

export async function recallForForm(number) {
  const r = recalls().get(number);
  if (!r) return null;
  const text = await textOf(number);
  return { ...brief(r), product: r.product, reason: r.reason, models: modelsNamed(r.product, text.code), text: text.code.slice(0, 1500), chars: text.code.length, lines: text.code.split("\n").length };
}

const AT_A_TIME = 20;
const tooMany = (n) => `Check up to ${AT_A_TIME} serials at a time. You entered ${n} — split them into batches so none is skipped.`;

/** number: a recall. model: as the recall writes it. serials: the judge's own. */
export async function catchOut({ number, model, serials }) {
  const ids = [...new Set((serials ?? []).map((s) => String(s).trim()).filter(Boolean))];
  if (ids.length > AT_A_TIME) return { problem: tooMany(ids.length) };
  const r = recalls().get(number);
  if (!r) return { error: "No recall with that number in the last 12 months." };
  model = String(model ?? "").trim();
  if (!model || !ids.length) return { error: "Give a model and at least one serial or lot number." };
  const text = await textOf(number);
  return {
    recall: brief(r),
    named: has(r.product + " " + text.code, model),
    chars: text.code.length,
    answers: (await Promise.all(ask(r, text, model, ids.map((serial) => ({ serial }))).map((a) => (a.answer === "no" ? elsewhere(a, r, recalls().recalls.filter((s) => s.event === r.event), textOf) : a))))
      .map((a) => ({ serial: a.unit.serial, answer: a.answer, by: a.by, quote: a.quote })),
  };
}

const STRENGTH = { unnamed: 0, no: 1, check: 2, yes: 3 };

function strongest(r, text, units, parsed) {
  const best = new Map(), under = new Map();
  const models = modelsNamed(r.product, text.code);
  function check(model, batch) {
    for (const { unit, answer, quote } of ask(r, text, model, batch, parsed)) {
      if (!best.has(unit) || STRENGTH[answer] > STRENGTH[best.get(unit).answer]) best.set(unit, { model, answer, quote });
      if (quote?.under && !models.includes(quote.under) && !under.has(unit)) under.set(unit, quote.under);
    }
  }
  for (const model of models) check(model, units);
  for (const model of new Set(under.values())) check(model, units.filter((unit) => under.get(unit) === model));
  return best;
}

// WHY: a lookup doesn't know the unit's model, so it never answers Not affected.
function found(r, text, { ids }, best) {
  if (best && STRENGTH[best.answer] >= STRENGTH.check) return { ...brief(r), ...best };
  const at = ids.map((id) => listedIn(text, id)).find(Boolean);
  return at ? { ...brief(r), model: best?.model ?? "", answer: "check", quote: { kind: "text", in: "code", start: at.start, end: at.end, ...excerpt(text.code, at.start, at.end) } } : null;
}

const ranges = new Map();
const rangesIn = (number, text) => ranges.get(number) ?? ranges.set(number, rangesOf(text)).get(number);

async function bySerial({ serials, words }) {
  if (!serials.length) return [];
  const store = await allTexts(), find = candidates(serials);
  const hits = new Map(serials.map((s) => [s.typed, []]));
  for (const r of store.recalls) {
    const text = store.text(r.number), ranges = rangesIn(r.number, text);
    const possible = find(text, ranges);
    if (!possible.length) continue;
    const parsed = parse(text.code, r.product);
    const units = possible.filter((s) => s.ids.some((id) => namesUnit(id, parsed, text))).map(({ typed, ids }) => ({ serial: typed, ids }));
    if (!units.length) continue;
    const best = strongest(r, text, units, parsed);
    const about = words.every((w) => `${r.number} ${r.firm} ${r.product}`.toLowerCase().includes(w));
    for (const unit of units) {
      const hit = found(r, text, unit, best.get(unit));
      if (hit) hits.get(unit.serial).push({ hit, about });
    }
  }
  return [...hits].map(([serial, all]) => {
    all.sort((a, b) => b.about - a.about || STRENGTH[b.hit.answer] - STRENGTH[a.hit.answer]
      || (b.hit.class === "I") - (a.hit.class === "I") || (a.hit.posted < b.hit.posted ? 1 : a.hit.posted > b.hit.posted ? -1 : 0));
    return { serial, total: all.length, hits: all.map((a) => a.hit) };
  });
}

export async function lookUp(words) {
  const typed = serialsIn(words);
  if (typed.serials.length > AT_A_TIME) return { problem: tooMany(typed.serials.length) };
  return { ...search(words), bySerial: await bySerial(typed) };
}
