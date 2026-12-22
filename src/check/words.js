// The words an answer is given in, on the page and on a task alike.

export const ANSWER = { yes: "Affected", check: "Look at this unit", no: "Not affected", unnamed: "Not this recall's model", none: "No answer now", gone: "No answer now" };

export const NO_LINE = {
  none: "The recall doesn't name this unit's model now: its model changed in Assets, or someone answered under Model names that it isn't the recall's model.",
  gone: "It left your equipment list in Assets after its task was opened, so the check no longer looks at it.",
};

/** A serial an equipment list writes where nobody knew it: "N/A", "unknown", "see tag". */
export const UNKNOWN = /^(?:n\/?a|none|unknown|unk|tbd|0+|-+|\?+|see\s+(?:tag|label|unit)|not\s+(?:known|available|listed)|no\s+serial|missing)$/iu;

const NAMED = "The recall names this model";

/** For a serial looked up with no model beside it. */
export const MAY_COVER = "This recall may cover the serial";

/** One sentence that leads into the recall's quoted line. id: the unit's serial or lot as its owner writes it. */
export function why(answer, quote, typed, named = NAMED) {
  const kind = quote?.kind, Noun = quote?.noun ?? "Serial", noun = Noun.toLowerCase();
  const id = quote?.read ?? typed, from = quote?.read ? `, read from the barcode,` : "";
  if (answer === "yes") {
    if (!quote?.text) return `${Noun} ${id}${from} is on the recall's list, but its line couldn't be shown here.`;
    if (kind === "inclusive") return `${Noun} ${id}${from} is the recall's own limit, and its words include it:`;
    if (kind === "range") return `${Noun} ${id}${from} is inside a range on the recall's list:`;
    if (kind === "all") return "The recall covers every unit of this model:";
    return `${Noun} ${id}${from} is on the recall's list:`;
  }
  if (answer === "unnamed") return "The recall doesn't name this model, so its list says nothing about the unit.";
  if (NO_LINE[answer]) return `${NO_LINE[answer]} Its request stays open until someone says what was done.`;
  if (answer === "check") {
    if (!id) return "The equipment list has no serial for this unit, and the recall names its model.";
    if (UNKNOWN.test(id.trim())) return `The equipment list gives "${id}" as this unit's serial, and the recall names its model.`;
    if (kind === "sibling") return `${Noun} ${id} is on this recall's list for another model, ${quote.recall}:`;
    if (kind === "part") return "The recall lists the serials of a part, not of the device, so someone has to look at the unit:";
    if (kind === "gtin") return quote.own ? `The barcode's product code, ${quote.gtin}, is not the one the recall gives this model, so someone has to check which product the unit is. This model's:` : `The barcode's product code, ${quote.gtin}, is the one the recall gives another product, so someone has to check which product the unit is${quote.text ? ":" : "."}`;
    if (kind === "missing") return `The barcode has no ${quote.missing} (${quote.ai}), and the recall lists this model by ${quote.missing}, so someone has to read it off the unit${quote.text ? ". The list:" : "."}`;
    if (kind === "elsewhere" && quote.own) return `${Noun} ${id} is listed under another model, ${quote.under}. The list for ${quote.own} starts here:`;
    if (kind === "elsewhere") return `${Noun} ${id} is in the recall's text, under another product${quote.under ? `, ${quote.under}` : ""}:`;
    if (kind === "groups") return `${Noun} ${id} is inside the range only if the maker counts its ${noun}s across their groups in order. Read group by group, ${quote.range.from} < ${id} < ${quote.range.to}, but the recall doesn't say the ${noun}s run that way:`;
    if (kind === "noids") return /^\d{12,14}$/.test(String(id).trim()) && quote.in !== "product" && quote.to - quote.from >= 12 ? `${id} is the product's UDI, not a unit's serial. No unit-level identifiers in this notice:` : "No unit-level identifiers in this notice. It names the product, so someone has to look at the unit:";
    if (kind === "condition" && quote.listed) return `${Noun} ${id} is on the recall's list, but only for units that meet this condition, which the equipment list doesn't show.${lookAt(quote)}`;
    if (kind === "maker") return `${Noun} ${id} is on this recall's list, under another product from the same maker:`;
    if (kind === "within") return `${Noun} ${id} is part of a longer number in the recall's text:`;
    if (kind === "text") return `${Noun} ${id} is in the recall's text, but not on this model's list:`;
    if (kind === "model") return `${named} and gives no list for it:`;
    if (quote?.limit) return limitWords(Noun, id, quote.limit);
    if (kind === "condition") return `${named}, but its list can't decide the unit.${lookAt(quote)}`;
    if (kind) return `${named}, but its list can't decide the unit:`;
    return `${named}, but its text can't decide the unit.`;
  }
  if (kind === "outside") return `${Noun} ${id}${from} is outside the recall's list:`;
  if (kind === "nearest") return `The recall's list doesn't name ${noun} ${id}. The nearest it lists:`;
  if (kind === "list") return `The recall's list doesn't name ${noun} ${id}. The list starts:`;
  return `The recall's list doesn't name ${noun} ${id}.`;
}

/** What a person checks on the unit, from the words that leave it undecided. */
function lookAt(quote) {
  const words = quote.text ?? "";
  const software = /software|firmware|(?<![a-z])sw(?![a-z])|version|revision/iu.test(words), date = /expir|manufactur|distribut|shipped|sold|built|dated?(?![a-z])/iu.test(words);
  if (software && date) return " Check the unit's date and software version against it:";
  if (software) return " Check the software version on the unit against it:";
  if (date) return " Check the unit's date against it:";
  if (/replac|component|part(?![a-z])|module|board|batter|assembl/iu.test(words)) return " Check that part of the unit against it:";
  return " Check the unit against it:";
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
