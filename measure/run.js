#!/usr/bin/env node
// Runs the matcher on the hand-labelled sets and counts what it gets right, misses and flags wrongly.
//
//   node measure/run.js          the table
//   node measure/run.js -v       and every device it answers differently from its label
//
// Each device is a model and a lot or serial placed against a real recall. Its label was written from reading the
// recall's own text: "yes" the recall names the unit, "no" it doesn't, "check" it names the model but no list can
// decide the unit. The notes in sets.json say how each set was made.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { check, link, linkKey } from "../src/check/check.js";
import { decide } from "../src/matcher/decide.js";
import { openStore } from "../src/recalls/store.js";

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

export async function fresh(name) {
  const { set, devices } = read(`${name}.json`);
  const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
  const units = devices.map((d, k) => ({ id: String(k), maker: d.maker, model: d.model, serial: d.serial }));
  const verdicts = new Map();
  for (const l of link(units, store.recalls)) {
    const d = l.kind !== "exact" && devices.find((x) => x.maker === l.maker && x.model === l.model && x.recall === l.recall);
    if (d) verdicts.set(linkKey(l.maker, l.model, l.recall), d.link ? "confirmed" : "rejected");
  }
  const { links, answers } = await check(units, store.recalls, (number) => store.text(number), verdicts);
  const tally = {}, linking = {}, wrong = [];
  devices.forEach((d, k) => {
    const l = links.find((x) => x.maker === d.maker && x.model === d.model && x.recall === d.recall);
    const linked = !l ? "none" : l.kind === "exact" ? "exact" : "named by a person";
    const got = answers.find((a) => a.recall === d.recall && a.unit.id === String(k))?.answer;
    const answer = got === "yes" || got === "check" ? got : "no";
    tally[d.expect + " " + answer] = (tally[d.expect + " " + answer] ?? 0) + 1;
    linking[(d.link ? "should link, " : "should not link, ") + linked] = (linking[(d.link ? "should link, " : "should not link, ") + linked] ?? 0) + 1;
    if (answer !== d.expect || (d.link && linked === "none") || (!d.link && linked !== "none")) wrong.push({ recall: d.recall, maker: d.maker, model: d.model, id: d.serial, link: d.link, linked, expect: d.expect, answer, why: d.why });
  });
  return { set, recalls: new Set(devices.map((d) => d.recall)).size, devices: devices.length, tally, linking, wrong };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = (r, key) => r.tally[key] ?? 0;
  const rows = [["set", "named by the recall", "found", "to a person", "MISSED", "not named", "left alone", "to a person", "FALSE ALARM", "needs a person", "to a person", "flagged", "missed"]];
  const latest = [];
  for (const name of ["fresh", "fresh-2"]) {
    const result = await fresh(name);
    const first = new URL(`${name}-result.json`, import.meta.url);
    if (!existsSync(first)) writeFileSync(first, JSON.stringify(result, null, 1) + "\n");
    latest.push(result);
  }
  const results = [...measure(), ...latest];
  for (const r of results) rows.push([r.set,
    n(r, "yes yes") + n(r, "yes check") + n(r, "yes no"), n(r, "yes yes"), n(r, "yes check"), n(r, "yes no"),
    n(r, "no no") + n(r, "no check") + n(r, "no yes"), n(r, "no no"), n(r, "no check"), n(r, "no yes"),
    n(r, "check check") + n(r, "check yes") + n(r, "check no"), n(r, "check check"), n(r, "check yes"), n(r, "check no")]);
  const wide = rows[0].map((_, k) => Math.max(...rows.map((row) => String(row[k]).length)));
  for (const row of rows) console.log(row.map((cell, k) => String(cell).padStart(wide[k])).join("  "));
  for (const r of latest) for (const [what, count] of Object.entries(r.linking).sort()) console.log(`${r.set}, ${what}: ${count}`);
  if (process.argv.includes("-v")) for (const r of results) for (const w of r.wrong) console.log(`set ${r.set} ${w.recall}: ${w.maker ? w.maker + " " : ""}${w.model} ${w.id} is labelled "${w.expect}"${w.linked ? ` (${w.link ? "links" : "doesn't link"}; linked: ${w.linked})` : ""} (${w.why}) and answered "${w.answer}"`);
}
