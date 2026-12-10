// What a task says: one for each unit of each recall, readable on its own in the service desk's queue.
import { ANSWER, where, why } from "../check/words.js";

const text = (value, ...marks) => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const paragraph = (...content) => ({ type: "paragraph", content: content.filter(Boolean) });
const CLASS = { I: "Class I", II: "Class II", III: "Class III" };

export const fdaPage = (recall) => `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfRES/res.cfm?id=${recall.id}`;

/** Days a task is given: 7 for a Class I recall, 30 for any other. The dates are the app's, not the FDA's. */
export const daysFor = (recallClass) => (recallClass === "I" ? 7 : 30);
export const dueOn = (recallClass, from = new Date()) => new Date(from.getTime() + daysFor(recallClass) * 86400000).toISOString().slice(0, 10);

export const PRIORITY = { I: "Critical", II: "High", III: "Medium", none: "High" };

export const priorityOf = (project, recallClass) => {
  const id = project.desk?.priorities?.[recallClass ?? "none"];
  return id ? { priority: { id } } : {};
};

const SAYS = { yes: "Recalled", check: "Look at this unit" };
export const summary = (unit, answer) => `${SAYS[answer] ?? SAYS.check}: ${unit.type || unit.model}, ${unit.where || "place not on the list"}, SN ${unit.serial || "not on the list"}`;

/** unit: from the equipment list. recall: its index line. action: what the recall asks for. Returns Jira's document format. */
export function description(unit, recall, answer, quote, action) {
  const content = [paragraph(text(why(answer, quote, unit.serial)))];
  if (quote) {
    content.push({ type: "blockquote", content: [paragraph(text(quote.text.slice(0, quote.from)), text(quote.text.slice(quote.from, quote.to), ...(quote.kind === "list" ? [] : ["strong", "underline"])), text(quote.text.slice(quote.to)))] });
    content.push(paragraph(text(`The FDA's recall ${quote.recall ?? recall.number}, ${where({ ...quote, recall: undefined })}.`, "em")));
  }
  if (answer === "check") content.push(paragraph(text("Look at the unit itself for what the recall names (its software version, its manufacturing date or its label), then close this task with what you found.")));
  content.push(paragraph(text("The unit: ", "strong"), text([unit.tag, [unit.maker, unit.model].filter(Boolean).join(" "), unit.serial && `serial ${unit.serial}`, unit.where, unit.owner && `owner ${unit.owner}`].filter(Boolean).join(" · "))));
  content.push(paragraph(text("The recall: ", "strong"), text(`${recall.number}, ${CLASS[recall.class] ?? "not classed yet"}, ${recall.firm.replace(/\.$/, "")}. `), { type: "text", text: "The FDA's page", marks: [{ type: "link", attrs: { href: fdaPage(recall) } }] }));
  content.push(paragraph(text("Why it was recalled: ", "strong"), text(recall.reason.replace(/\s+/g, " ").slice(0, 600))));
  if (action) content.push(paragraph(text("What the maker asks for: ", "strong"), text(action.replace(/\s+/g, " ").slice(0, 900) + (action.length > 900 ? " …" : ""))));
  content.push(paragraph(text(`The due date is Recall Match's own: ${daysFor(recall.class)} days from the day the task opened (7 for a Class I recall, 30 for the others). The FDA sets none.`, "em")));
  return { type: "doc", version: 1, content };
}

/** What was done with a unit, as the paragraph a closed task's description opens with. zone: the person's time zone in Jira. */
export const done = (what, by, at, zone) => paragraph(text("What was done: ", "strong"), text(`${what} (${by}, ${new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: zone })})`));

/** A search that didn't find the unit, as the paragraph an open task's description opens with. */
export const notFound = (where, by, at, zone) => paragraph(text("Not found yet: ", "strong"), text(`${where} (${by}, ${new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: zone })}). This task stays open until someone records what became of the unit.`));

const lead = (node) => node?.type === "paragraph" ? node.content?.[0]?.text : undefined;
/** Paragraphs the app puts at the head of a description, above what it wrote when it opened the request. */
const NOTES = ["Answer changed: ", "Not found yet: ", "What was done: "];
const UNIT = "The unit: ";

/** The paragraph that says a request's answer changed, and from what. It carries no date, so telling it again changes nothing. */
const changed = (was, answer) => paragraph(text("Answer changed: ", "strong"), text(`Recall Match opened this request as "${ANSWER[was]}". It now says "${ANSWER[answer]}", for the reason below, from its weekly check. The request stays open until someone records what was done.`));

/**
 * An open request told its unit's new answer, so Jira says what the app says. Only the app's own words change: the
 * "Recalled" or "Look at this unit" its summary opens with, and the part of its description the answer wrote (from
 * below the app's notes down to "The unit: "), with a note at the head of what changed. A summary that doesn't open
 * with the app's words, a description without "The unit: ", and everything else a person wrote stay as they are.
 * fields: the request's { summary, description } in Jira. Returns the fields to change, {} when Jira already says it.
 */
export function retold(fields, unit, recall, was, answer, quote, action) {
  const out = {};
  const opened = `${SAYS[was]}: `;
  if (typeof fields.summary === "string" && fields.summary.startsWith(opened)) out.summary = `${SAYS[answer]}: ${fields.summary.slice(opened.length)}`;
  const doc = fields.description ?? { type: "doc", version: 1, content: [] };
  const nodes = doc.content ?? [];
  let top = 0;
  while (top < nodes.length && NOTES.includes(lead(nodes[top]))) top++;
  const notes = nodes.slice(0, top).filter((n) => lead(n) !== "Answer changed: ");
  const rest = nodes.findIndex((n, i) => i >= top && lead(n) === UNIT);
  const fresh = description(unit, recall, answer, quote, action).content;
  const said = rest < 0 ? nodes.slice(top) : [...fresh.slice(0, fresh.findIndex((n) => lead(n) === UNIT)), ...nodes.slice(rest)];
  const next = { ...doc, content: [changed(was, answer), ...notes, ...said] };
  if (JSON.stringify(next) !== JSON.stringify(doc)) out.description = next;
  return out;
}
