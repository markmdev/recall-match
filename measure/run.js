#!/usr/bin/env node
// Runs the matcher on the hand-labelled sets and counts what it gets right, misses and flags wrongly.
//
//   node measure/run.js          the table, and measure/latest.json: this build's run on the two fresh sets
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

/**
 * One fresh set through the whole check. confirm: a person's answer on each loose model name, taken from the set's
 * labels as if someone had answered under Model names; without it, a unit whose name nobody has confirmed is
 * "waiting", as it is on a site before anyone answers.
 */
export async function fresh(name, { confirm = true } = {}) {
  const { set, devices } = read(`${name}.json`);
  const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
  const units = devices.map((d, k) => ({ id: String(k), maker: d.maker, model: d.model, serial: d.serial }));
  const verdicts = new Map();
  for (const l of link(units, store.recalls)) {
    const d = l.kind !== "exact" && devices.find((x) => x.maker === l.maker && x.model === l.model && x.recall === l.recall);
    if (d && confirm) verdicts.set(linkKey(l.maker, l.model, l.recall), d.link ? "confirmed" : "rejected");
  }
  const { links, answers } = await check(units, store.recalls, (number) => store.text(number), verdicts);
  const tally = {}, linking = {}, wrong = [];
  devices.forEach((d, k) => {
    const l = links.find((x) => x.maker === d.maker && x.model === d.model && x.recall === d.recall);
    const linked = !l ? "none" : l.kind === "exact" ? "exact" : confirm ? "named by a person" : "waiting for a name";
    const got = answers.find((a) => a.recall === d.recall && a.unit.id === String(k))?.answer;
    const answer = got === "yes" || got === "check" ? got : l?.state === "asked" ? "waiting" : "no";
    tally[d.expect + " " + answer] = (tally[d.expect + " " + answer] ?? 0) + 1;
    linking[(d.link ? "should link, " : "should not link, ") + linked] = (linking[(d.link ? "should link, " : "should not link, ") + linked] ?? 0) + 1;
    if (confirm && (answer !== d.expect || (d.link && linked === "none") || (!d.link && linked !== "none"))) wrong.push({ recall: d.recall, maker: d.maker, model: d.model, id: d.serial, link: d.link, linked, expect: d.expect, answer, why: d.why });
  });
  return { set, recalls: new Set(devices.map((d) => d.recall)).size, devices: devices.length, tally, linking, wrong };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = (r, key) => r.tally[key] ?? 0;
  const rows = [["set", "named by the recall", "found", "to a person", "waiting for a name", "MISSED", "not named", "left alone", "to a person", "waiting for a name", "FALSE ALARM", "needs a person", "to a person", "flagged", "waiting for a name", "missed"]];
  const latest = [], kept = {};
  for (const name of ["fresh", "fresh-2"]) {
    const result = await fresh(name), unconfirmed = await fresh(name, { confirm: false });
    const first = new URL(`${name}-result.json`, import.meta.url);
    if (!existsSync(first)) writeFileSync(first, JSON.stringify(result, null, 1) + "\n");
    latest.push(result, { ...unconfirmed, set: `${name}, no name confirmed` });
    kept[name] = { confirmed: result, unconfirmed: { set: unconfirmed.set, recalls: unconfirmed.recalls, devices: unconfirmed.devices, tally: unconfirmed.tally, linking: unconfirmed.linking } };
  }
  writeFileSync(new URL("latest.json", import.meta.url), JSON.stringify(kept, null, 1) + "\n");
  const results = [...measure(), ...latest];
  const all = (r, label) => ["yes", "check", "waiting", "no"].reduce((sum, a) => sum + n(r, `${label} ${a}`), 0);
  for (const r of results) rows.push([r.set,
    all(r, "yes"), n(r, "yes yes"), n(r, "yes check"), n(r, "yes waiting"), n(r, "yes no"),
    all(r, "no"), n(r, "no no"), n(r, "no check"), n(r, "no waiting"), n(r, "no yes"),
    all(r, "check"), n(r, "check check"), n(r, "check yes"), n(r, "check waiting"), n(r, "check no")]);
  const wide = rows[0].map((_, k) => Math.max(...rows.map((row) => String(row[k]).length)));
  for (const row of rows) console.log(row.map((cell, k) => String(cell).padStart(wide[k])).join("  "));
  for (const r of latest) for (const [what, count] of Object.entries(r.linking).sort()) if (!r.set.includes("no name confirmed") || what.includes("waiting")) console.log(`${r.set}, ${what}: ${count}`);
  if (process.argv.includes("-v")) for (const r of results) for (const w of r.wrong) console.log(`set ${r.set} ${w.recall}: ${w.maker ? w.maker + " " : ""}${w.model} ${w.id} is labelled "${w.expect}"${w.linked ? ` (${w.link ? "links" : "doesn't link"}; linked: ${w.linked})` : ""} (${w.why}) and answered "${w.answer}"`);
}
