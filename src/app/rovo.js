import { kvs } from "@forge/kvs";
import { ask, elsewhere } from "../check/check.js";
import { NOT_YOURS, isAdmin } from "./access.js";
import { asUser } from "./http.js";
import { ANSWER, where, why } from "../check/words.js";
import { rows } from "./db.js";
import { brief, known, textOf } from "./recalls.js";
import { ORDER, unitOf } from "./run.js";
import { parsed, strongest } from "./views.js";

const NO_LIST = "No equipment list is loaded in Recall Match yet, so no unit of yours has an answer. Load the sample hospital or check your own list in the app.";

const WAITING = "Waiting for a person to confirm the model name";

const line = (quote) => quote && { where: where(quote), text: quote.text, marked: quote.text.slice(quote.from, quote.to) };

// Both actions run as the person asking Rovo, or the outside AI client they signed in to, so they show the units only
// to someone who may see them in the app.
export async function underRecall(payload) {
  if (!(await kvs.get("setup"))?.ready) return { said: NO_LIST };
  if (!(await isAdmin(asUser()))) return { said: NOT_YOURS };
  const wanted = String(payload?.recallClass ?? "I").toUpperCase().replace(/^CLASS\s*/, "");
  const store = await known();
  const [answers, tasks, units, asked] = await Promise.all([rows("SELECT unit_id, recall, event, answer, quote FROM answers WHERE answer <> 'no'"), rows("SELECT unit_id, event, issue_key, due, outcome FROM tasks"), rows("SELECT * FROM units"), rows("SELECT maker, model, recall FROM links WHERE state = 'asked'")]);
  const unit = new Map(units.map((u) => [u.id, unitOf(u)])), task = new Map(tasks.map((t) => [t.unit_id + " " + t.event, t]));
  const events = new Map();
  const classed = answers.filter((a) => (store.get(a.recall)?.class ?? "NONE") === wanted);
  for (const a of [...strongest(classed).values()].map(parsed)) {
    const recall = store.get(a.recall);
    const e = events.get(a.event) ?? { ...brief(recall), numbers: [], units: [] };
    if (!e.numbers.includes(a.recall)) e.numbers.push(a.recall);
    const t = task.get(a.unit_id + " " + a.event), u = unit.get(a.unit_id) ?? {};
    e.units.push({ tag: u.tag, type: u.type, maker: u.maker, model: u.model, serial: u.serial, ward: u.where, owner: u.owner, recall: a.recall, answer: ANSWER[a.answer], says: why(a.answer, a.quote, u.serial), line: line(a.quote && { ...a.quote, recall: a.quote.recall ?? a.recall }), task: t && { key: t.issue_key, due: t.due, done: Boolean(t.outcome) } });
    events.set(a.event, e);
  }
  const recalls = [...events.values()], answered = new Set(classed.map((a) => a.unit_id)), on = answered.size, pending = new Map();
  for (const l of asked.filter((l) => (store.get(l.recall)?.class ?? "NONE") === wanted).sort((a, b) => a.recall.localeCompare(b.recall))) {
    for (const u of units.filter((u) => u.maker === l.maker && u.model === l.model && !answered.has(u.id) && !pending.has(u.id)).map(unitOf)) {
      pending.set(u.id, { tag: u.tag, type: u.type, maker: u.maker, model: u.model, serial: u.serial, ward: u.where, owner: u.owner, recall: l.recall, answer: WAITING });
    }
  }
  const waiting = [...pending.values()], w = waiting.length;
  const [one, many] = wanted === "NONE" ? ["recall the FDA hasn't classed yet", "recalls the FDA hasn't classed yet"] : [`Class ${wanted} recall`, `Class ${wanted} recalls`];
  const found = on === 0 ? (w ? `None of your units is known to be on a ${one} yet.` : `None of your units is on a ${one}.`) : `${on === 1 ? "1 of your units is" : `${on} of your units are`} on ${recalls.length === 1 ? `a ${one}` : `${recalls.length} ${many}`}.`;
  const more = on ? " more" : "";
  const open = w ? ` ${w === 1 ? `1${more} unit waits` : `${w}${more} units wait`} for a Jira admin to confirm, under Model names in Recall Match, that ${w === 1 ? "its" : "their"} model is the one a ${one} names.` : "";
  return { said: found + open, recalls, waiting };
}

export async function serialOnRecall(payload) {
  const serial = String(payload?.serial ?? "").trim(), number = String(payload?.recall ?? "").trim().toUpperCase(), model = String(payload?.model ?? "").trim();
  if (!serial || !number) return { said: "Give a serial number and a recall number, such as Z-2207-2026." };
  const store = await known(), recall = store.get(number);
  if (!recall) return { said: `Recall Match has no recall ${number}. Its numbers look like Z-2207-2026: the FDA's number for one product line.` };
  const listed = (await kvs.get("setup"))?.ready, mayList = listed && (await isAdmin(asUser()));
  if (mayList) {
    const units = (await rows("SELECT * FROM units WHERE UPPER(serial) = ?", serial.toUpperCase())).map(unitOf);
    if (units.length) {
      const answers = (await rows(`SELECT unit_id, recall, event, answer, quote FROM answers WHERE event = ? AND unit_id IN (${units.map(() => "?").join(", ")})`, recall.event, ...units.map((u) => u.id))).map(parsed);
      const linked = await rows("SELECT maker, model, state FROM links WHERE recall = ?", number);
      const tasks = await rows(`SELECT unit_id, issue_key, due, outcome FROM tasks WHERE event = ? AND unit_id IN (${units.map(() => "?").join(", ")})`, recall.event, ...units.map((u) => u.id));
      return {
        recall: brief(recall),
        units: units.map((u) => {
          const own = answers.filter((a) => a.unit_id === u.id && a.recall === number), other = [...strongest(answers.filter((a) => a.unit_id === u.id)).values()][0];
          const a = [...strongest(own).values()][0], state = linked.find((l) => l.maker === u.maker && l.model === u.model)?.state;
          const answer = a ? ANSWER[a.answer] : state === "asked" ? WAITING : ANSWER.unnamed;
          const says = a ? why(a.answer, a.quote, u.serial) : state === "asked" ? `A person hasn't yet said whether "${u.model}" on your list is the model ${number} names. A Jira admin answers it in Recall Match, under Model names.` : "This recall doesn't name the model your list gives for this unit.";
          const also = other && other.recall !== number && ORDER[other.answer] > (ORDER[a?.answer] ?? -1) ? { recall: other.recall, answer: ANSWER[other.answer], says: why(other.answer, other.quote, u.serial), line: line(other.quote && { ...other.quote, recall: other.quote.recall ?? other.recall }) } : undefined;
          const t = tasks.find((t) => t.unit_id === u.id);
          return { tag: u.tag, type: u.type, maker: u.maker, model: u.model, ward: u.where, answer, says, line: line(a?.quote), task: t && { key: t.issue_key, due: t.due, done: Boolean(t.outcome) }, ...(also ? { alsoOn: also } : {}) };
        }),
      };
    }
  }
  if (listed && !mayList && !model) return { recall: brief(recall), said: `${NOT_YOURS} Without the list, give the model as the recall writes it, and the app checks the serial against ${number}'s own text.` };
  if (!model) return { recall: brief(recall), said: `No unit on your list has serial ${serial}. Give the model as the recall writes it, and the app checks the serial against ${number}.` };
  const [first] = ask(recall, await textOf(number), model, [{ serial }]);
  const a = first.answer === "no" ? await elsewhere(first, recall, store.recalls.filter((r) => r.event === recall.event), textOf) : first;
  return { recall: brief(recall), serial, model, answer: ANSWER[a.answer], says: why(a.answer, a.quote, serial), line: line(a.quote) };
}
