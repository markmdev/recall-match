// Links a hospital's own name for a device (its maker and model, as the equipment list writes them) to the recalls
// that are about that product.
//   "exact"  the maker is named and the model stands in the recall as the list writes it, give or take spaces and
//            hyphens. Good enough to open a task without asking.
//   "loose"  the maker is named and every strong part of the model is somewhere in the recall's product text or the
//            start of its lot and serial text, where a catalog number often stands alone; for a model with no
//            number, its first word ("Panda" of "Panda iRes"). Half of these are wrong, so a person confirms each once.
//   A maker is named under any of its names: the FDA files GE's Panda warmers under Datex-Ohmeda.
// Each link carries `as`: the model as the recall spells it, which is what the unit matcher has to be asked about.

const COMPANY_WORDS = /(?<![a-z0-9])(?:ltd|limited|plc|inc|llc|corp|corporation|co|uk|usa|us|gmbh|ag|sa|bv|group|medical|healthcare|health|care|systems?|international|technology|technologies|europe|the|and|of|company|products|instruments?|scientific|diagnostics?|electronic|laboratories|labs)(?![a-z0-9])/g;

const OTHER_NAMES = [
  ["ge", "general electric", "datex ohmeda", "ohmeda"],
  ["stryker", "physio control"],
  ["getinge", "maquet", "datascope"],
  ["bd", "becton dickinson", "carefusion"],
  ["baxter", "hill rom", "hillrom", "liko"],
  ["medtronic", "covidien"],
  ["draeger", "drager", "draegerwerk", "dragerwerk"],
  ["sysmex", "cellavision"],
  ["fresenius", "fmc"],
  ["werfen", "instrumentation laboratory"],
];

/** A maker's name without its company words: "Welch Allyn UK Ltd." is "welch allyn", "C.R. Bard" is "cr bard". */
export const makerCore = (maker) => maker.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
  .replace(/(?<![a-z0-9])([a-z0-9]) (?=[a-z0-9](?![a-z0-9]))/g, "$1").replace(COMPANY_WORDS, " ").split(/\s+/).filter(Boolean).join(" ");

export const makerNames = (maker) => {
  const core = makerCore(maker);
  return OTHER_NAMES.find((names) => names.includes(core)) ?? [core];
};

const named = new WeakMap();
const nameText = (recall) => {
  if (!named.has(recall)) named.set(recall, ` ${makerCore(recall.firm + " " + recall.product)} `);
  return named.get(recall);
};

export const namesMaker = (names, recall) => names.some((n) => nameText(recall).includes(` ${n} `));

const firmCore = new WeakMap();
export const firmWithin = (maker, recall) => {
  if (!firmCore.has(recall)) firmCore.set(recall, makerCore(recall.firm));
  const firm = firmCore.get(recall), words = makerCore(maker).split(" ");
  return firm.length >= 5 && firm.split(" ").every((w) => words.includes(w));
};

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * What one maker-and-model pair looks for. Returns null for a pair too short to link on: a one-letter maker, or a
 * model of fewer than three letters and digits.
 */
export function linker(maker, model) {
  const names = makerNames(maker);
  if (names[0].length < 2 || squash(model).length < 3) return null;
  // the model as written, letting spaces and hyphens between its letters and digits differ
  const parts = model.match(/[A-Za-z]+|\d+/g);
  const asWritten = new RegExp(`(?<![A-Za-z0-9])${parts.map(escape).join("[\\s\\-]*")}(?![A-Za-z0-9])`, "i");
  const split = model.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const joined = split.flatMap((w, n, all) => (/^[a-z]{1,3}$/.test(w) && /^\d{2,}$/.test(all[n + 1] ?? "") ? [w + all[n + 1]] : /^\d{2,}$/.test(w) && /^[a-z]{1,3}$/.test(all[n - 1] ?? "") ? [] : [w]));
  const looks = [looseOn(split, false), looseOn(joined, joined.length > 1)].filter(Boolean);

  /** recall: { firm, product, head }, head being the start of its lot and serial text. */
  return (recall) => {
    if (!namesMaker(names, recall) && !firmWithin(maker, recall)) return null;
    const text = recall.product + " " + (recall.head ?? "");
    const exact = asWritten.exec(text);
    if (exact) return { kind: "exact", as: exact[0] };
    const low = text.toLowerCase();
    for (const look of looks) {
      const at = look(low);
      if (!at) continue;
      const from = low.slice(0, at.index).search(/[^\s,;:()]*$/), to = at.index + at[0].length + low.slice(at.index + at[0].length).search(/[\s,;:()]|$/);
      return { kind: "loose", as: text.slice(from, to).replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "") };
    }
    return null;
  };
}

/**
 * The loose look for a model's words: a word of three letters or more, a number of two digits or more, or a code
 * of letters and digits ("FM20", "A350"). A word or a code has to stand alone, though a code's letters and digits
 * may be spaced ("FM 20"). A number of three digits or more may sit inside a longer code ("350" in "A350XL"); a
 * two-digit one has to stand alone too, or it is found in every catalog number. It needs two strong words, or one
 * when the model's other words were joined into it. Returns, for a recall's text in lower case, where its number
 * (or its one word) is, or null; null for words too few to look for.
 */
function looseOn(words, alone) {
  const strong = words.filter((w) => (/^[a-z]+$/.test(w) ? w.length >= 3 : /^\d+$/.test(w) ? w.length >= 2 : w.length >= 3));
  if (strong.length < 2 && !(alone && strong.length === 1)) return null;
  const hasNumber = strong.some((w) => /\d/.test(w));
  const parts = Object.fromEntries(strong.map((w) => [w,
    /^[a-z]+$/.test(w) ? new RegExp(`(?<![a-z])${w}(?![a-z])`)
    : /^\d+$/.test(w) ? (w.length >= 3 ? new RegExp(`(?<![0-9])${w}(?![0-9])`) : new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`))
    : new RegExp(`(?<![a-z0-9])${w.match(/[a-z]+|\d+/g).join("[\\s\\-]*")}(?![a-z0-9])`)]));
  const number = hasNumber ? strong.filter((w) => /\d/.test(w)).sort((a, b) => b.length - a.length)[0] : strong[0];
  return (low) => ((hasNumber ? strong.every((p) => parts[p].test(low)) : parts[strong[0]].test(low)) ? parts[number].exec(low) : null);
}
