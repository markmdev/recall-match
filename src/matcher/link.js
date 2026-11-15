// Links a hospital's own name for a device (its maker and model, as the equipment list writes them) to the recalls
// that are about that product.
//   "exact"  the maker is named and the model stands in the recall as the list writes it, give or take spaces and
//            hyphens. Good enough to open a task without asking.
//   "loose"  the maker is named and every strong part of the model is somewhere in the recall's product text or the
//            start of its lot and serial text, where a catalog number often stands alone. Half of these are wrong,
//            so a person confirms each once.
// Each link carries `as`: the model as the recall spells it, which is what the unit matcher has to be asked about.

const COMPANY_WORDS = /(?<![a-z0-9])(?:ltd|limited|plc|inc|llc|corp|corporation|co|uk|usa|us|gmbh|ag|sa|bv|group|medical|healthcare|health|care|systems?|international|technology|technologies|europe|the|and|of|company|products|instruments?|scientific|diagnostics?|electronic|laboratories|labs)(?![a-z0-9])/g;

/** A maker's name without its company words: "Welch Allyn UK Ltd." is "welch allyn". */
export const makerCore = (maker) => maker.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(COMPANY_WORDS, " ").split(/\s+/).filter(Boolean).join(" ");

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * What one maker-and-model pair looks for. Returns null for a pair too short to link on: a one-letter maker, or a
 * model of fewer than three letters and digits.
 */
export function linker(maker, model) {
  const core = makerCore(maker);
  if (core.length < 2 || squash(model).length < 3) return null;
  const makerNamed = new RegExp(`(?<![a-z0-9])${escape(core).replaceAll(" ", "\\s+")}(?![a-z0-9])`);
  // the model as written, letting spaces and hyphens between its letters and digits differ
  const parts = model.match(/[A-Za-z]+|\d+/g);
  const asWritten = new RegExp(`(?<![A-Za-z0-9])${parts.map(escape).join("[\\s\\-]*")}(?![A-Za-z0-9])`, "i");
  // Its strong words, as the list writes them: a word of three letters or more, a number of two digits or more, or
  // a code of letters and digits ("FM20", "A350"). A word or a code has to stand alone, though a code's letters and
  // digits may be spaced ("FM 20"). A number of three digits or more may sit inside a longer code ("350" in
  // "A350XL"); a two-digit one has to stand alone too, or it is found in every catalog number.
  const strong = model.toLowerCase().split(/[^a-z0-9]+/).filter((w) => (/^[a-z]+$/.test(w) ? w.length >= 3 : /^\d+$/.test(w) ? w.length >= 2 : w.length >= 3));
  const hasNumber = strong.some((w) => /\d/.test(w));
  const looseParts = Object.fromEntries(strong.map((w) => [w,
    /^[a-z]+$/.test(w) ? new RegExp(`(?<![a-z])${w}(?![a-z])`)
    : /^\d+$/.test(w) ? (w.length >= 3 ? new RegExp(`(?<![0-9])${w}(?![0-9])`) : new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`))
    : new RegExp(`(?<![a-z0-9])${w.match(/[a-z]+|\d+/g).join("[\\s\\-]*")}(?![a-z0-9])`)]));

  /** recall: { firm, product, head }, head being the start of its lot and serial text. */
  return (recall) => {
    if (!makerNamed.test((recall.firm + " " + recall.product).toLowerCase())) return null;
    const text = recall.product + " " + (recall.head ?? "");
    const exact = asWritten.exec(text);
    if (exact) return { kind: "exact", as: exact[0] };
    if (!hasNumber || strong.length < 2) return null;      // a loose link needs a number and one more part to stand on
    const low = text.toLowerCase();
    if (!strong.every((p) => looseParts[p].test(low))) return null;
    // the recall's own spelling: where its text holds the model's longest word with a number, out to the spaces around it
    const number = strong.filter((w) => /\d/.test(w)).sort((a, b) => b.length - a.length)[0];
    const at = looseParts[number].exec(low);
    const from = low.slice(0, at.index).search(/[^\s,;:()]*$/), to = at.index + at[0].length + low.slice(at.index + at[0].length).search(/[\s,;:()]|$/);
    return { kind: "loose", as: text.slice(from, to).replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "") };
  };
}
