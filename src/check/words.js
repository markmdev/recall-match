// The words an answer is given in, on the page and on a task alike.

export const ANSWER = { yes: "Affected", check: "Look at this unit", no: "Not affected", unnamed: "Not this recall's model", none: "No answer now", gone: "No answer now" };

/** A serial an equipment list writes where nobody knew it: "N/A", "unknown", "see tag". */
export const UNKNOWN = /^(?:n\/?a|none|unknown|unk|tbd|0+|-+|\?+|see\s+(?:tag|label|unit)|not\s+(?:known|available|listed)|no\s+serial|missing)$/iu;

/** One sentence that leads into the recall's quoted line. id: the unit's serial or lot as its owner writes it. */
export function why(answer, quote, id) {
  const kind = quote?.kind, Noun = quote?.noun ?? "Serial", noun = Noun.toLowerCase();
  if (answer === "yes") {
    if (kind === "range") return `${Noun} ${id} is inside a range on the recall's list:`;
    if (kind === "all") return "The recall covers every unit of this model:";
    return `${Noun} ${id} is on the recall's list:`;
  }
  if (answer === "unnamed") return "The recall doesn't name this model, so its list says nothing about the unit.";
  if (answer === "none") return "The recall doesn't name this unit's model now: its model changed in Assets, or someone answered under Model names that it isn't the recall's model. Its task stays open until someone says what was done.";
  if (answer === "gone") return "It left your equipment list in Assets after its task was opened, so the check no longer looks at it. Its task stays open until someone says what was done.";
  if (answer === "check") {
    if (!id) return "The equipment list has no serial for this unit, and the recall names its model.";
    if (UNKNOWN.test(id.trim())) return `The equipment list gives "${id}" as this unit's serial, and the recall names its model.`;
    if (kind === "sibling") return `${Noun} ${id} is on this recall's list for another model, ${quote.recall}:`;
    if (kind === "part") return "The recall lists the serials of a part, not of the device, so someone has to look at the unit:";
    if (kind === "elsewhere") return `${Noun} ${id} is in the recall's text, under another product:`;
    if (kind === "maker") return `${Noun} ${id} is on this recall's list, under another product from the same maker:`;
    if (kind === "within") return `${Noun} ${id} is part of a longer number in the recall's text:`;
    if (kind === "text") return `${Noun} ${id} is in the recall's text, but not on this model's list:`;
    if (kind === "model") return "The recall names this model and gives no list for it:";
    if (quote?.limit) return limitWords(Noun, id, quote.limit);
    if (kind) return "The recall names this model, but its list can't decide the unit:";
    return "The recall names this model, but its text can't decide the unit.";
  }
  if (kind === "outside") return `${Noun} ${id} is outside the recall's list:`;
  if (kind === "nearest") return `The recall's list doesn't name ${noun} ${id}. The nearest it lists:`;
  if (kind === "list") return `The recall's list doesn't name ${noun} ${id}. The list starts:`;
  return `The recall's list doesn't name ${noun} ${id}.`;
}

/** Where the quoted line is in the recall's text. */
export function where(quote) {
  const whose = quote.recall ? `${quote.recall}'s` : "the recall's";
  if (quote.in === "product") return `from ${whose} product description`;
  if (quote.lines > 1) return `line ${quote.line.toLocaleString("en-US")} of ${quote.lines.toLocaleString("en-US")}${quote.recall ? ` in ${quote.recall}` : ""}`;
  return `${whose} list`;
}

function limitWords(Noun, id, { value, side, covers }) {
  const where = side === "at" ? `is the recall's limit itself` : `is ${side} the recall's limit of ${value}`;
  return `${Noun} ${id} ${where}, so the recall ${covers ? "covers it" : "doesn't cover it"} if the maker numbers its ${Noun.toLowerCase()}s in order:`;
}
