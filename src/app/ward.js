import { kvs } from "@forge/kvs";
import { UNKNOWN } from "../check/words.js";
import { rows } from "./db.js";
import { brief, fresh, textOf } from "./recalls.js";
import { unitOf } from "./run.js";
import { strongest } from "./views.js";

const escaped = (id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const said = (words, id) => Boolean(id) && id.length >= 4 && !UNKNOWN.test(id) && new RegExp(`(?<![\\p{L}\\p{N}])${escaped(id)}(?![\\p{L}\\p{N}])`, "iu").test(words);

export async function ward({ words, objects }) {
  if (!(await kvs.get("setup"))?.ready) return { units: [] };
  const units = (await rows("SELECT * FROM units")).map(unitOf).filter((u) => objects.includes(u.id) || said(words, u.tag) || said(words, u.serial));
  if (!units.length) return { units: [] };
  const ids = units.map((u) => u.id), marks = ids.map(() => "?").join(", ");
  const [answers, tasks] = await Promise.all([
    rows(`SELECT unit_id, recall, event, answer, quote FROM answers WHERE answer IN ('yes', 'check') AND unit_id IN (${marks})`, ...ids),
    rows(`SELECT unit_id, event FROM tasks WHERE outcome IS NULL AND unit_id IN (${marks})`, ...ids),
  ]);
  const store = await fresh(), open = new Set(tasks.map((t) => t.unit_id + " " + t.event)), unit = new Map(units.map((u) => [u.id, u]));
  const under = [...strongest(answers.filter((a) => open.has(a.unit_id + " " + a.event) && store.get(a.recall)?.class === "I")).values()];
  const named = new Map();
  for (const a of under) {
    const u = unit.get(a.unit_id), had = named.get(u.id) ?? { tag: u.tag, type: u.type, model: u.model, serial: u.serial, where: u.where, answer: a.answer, recalls: [] };
    if (a.answer === "yes") had.answer = "yes";
    had.recalls.push({ ...brief(store.get(a.recall)), answer: a.answer, action: (await textOf(a.recall)).action ?? "" });
    named.set(u.id, had);
  }
  return { units: [...named.values()] };
}
