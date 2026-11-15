#!/usr/bin/env node
// Runs the matcher on the hand-labelled sets and counts what it gets right, misses and flags wrongly.
//
//   node measure/run.js          the table
//   node measure/run.js -v       and every device it answers differently from its label
//
// Each device is a model and a lot or serial placed against a real recall. Its label was written from reading the
// recall's own text: "yes" the recall names the unit, "no" it doesn't, "check" it names the model but no list can
// decide the unit. The notes in sets.json say how each set was made.
import { readFileSync } from "node:fs";
import { decide } from "../src/matcher/decide.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const readings = read("readings.json");

/** For each set: how many devices with each label got each answer, and the ones answered differently. */
export function measure() {
  return read("sets.json").map(({ set, recalls, devices }) => {
    const tally = {}, wrong = [], by = {};
    for (const d of devices) {
      const r = recalls[d.recall];
      const { answer, by: who } = decide({ code: r.code, desc: r.description }, d.model, d.id, readings[r.number] ?? null);
      tally[d.expect + " " + answer] = (tally[d.expect + " " + answer] ?? 0) + 1;
      by[who.startsWith("code") ? "code" : "model"] = (by[who.startsWith("code") ? "code" : "model"] ?? 0) + 1;
      if (answer !== d.expect) wrong.push({ recall: r.number, model: d.model, id: d.id, expect: d.expect, answer, why: d.why });
    }
    return { set, recalls: recalls.length, devices: devices.length, tally, wrong, by };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = (r, key) => r.tally[key] ?? 0;
  const rows = [["set", "named by the recall", "found", "to a person", "MISSED", "not named", "left alone", "to a person", "FALSE ALARM", "needs a person", "to a person", "flagged", "missed"]];
  const results = measure();
  for (const r of results) rows.push([r.set,
    n(r, "yes yes") + n(r, "yes check") + n(r, "yes no"), n(r, "yes yes"), n(r, "yes check"), n(r, "yes no"),
    n(r, "no no") + n(r, "no check") + n(r, "no yes"), n(r, "no no"), n(r, "no check"), n(r, "no yes"),
    n(r, "check check") + n(r, "check yes") + n(r, "check no"), n(r, "check check"), n(r, "check yes"), n(r, "check no")]);
  const wide = rows[0].map((_, k) => Math.max(...rows.map((row) => String(row[k]).length)));
  for (const row of rows) console.log(row.map((cell, k) => String(cell).padStart(wide[k])).join("  "));
  if (process.argv.includes("-v")) for (const r of results) for (const w of r.wrong) console.log(`set ${r.set} ${w.recall}: ${w.model} ${w.id} is labelled "${w.expect}" (${w.why}) and answered "${w.answer}"`);
}
