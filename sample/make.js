#!/usr/bin/env node
// Makes sample/hospital.json from sample/spec.js and the recalls that ship with the app. Run again after
// `node data/build.js`; the same inputs give the same list.
import { readFileSync, writeFileSync } from "node:fs";
import { linker } from "../src/matcher/link.js";
import { openStore } from "../src/recalls/store.js";
import { others, places, recalled } from "./spec.js";

const here = (path) => new URL(path, import.meta.url).pathname;
const store = openStore((name) => readFileSync(here("../recalls/" + name)));

let seed = 20261115;
const random = () => {      // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const LETTERS = "ABCDEFGHJKLMNPRSTUVWXYZ";
const shaped = (shape) => shape.replace(/\{(\d*)([dL])\}/g, (_, n, kind) => Array.from({ length: Number(n || 1) }, () => (kind === "d" ? Math.floor(random() * 10) : pick([...LETTERS]))).join(""));
const place = (kind) => pick(places[kind]).replace(/\{(\d+)-(\d+)\}/, (_, a, z) => String(Number(a) + Math.floor(random() * (Number(z) - Number(a) + 1))));
const written = (serial, how) => (how === "no hyphen" ? serial.replaceAll("-", "") : how === "lower case" ? serial.toLowerCase() : serial);

const units = [];
const add = (group, where, serial, placed) => units.push({ type: group.type, maker: group.maker, model: group.model, serial, where, owner: group.owner, ...(placed ? { placed } : {}) });

for (const g of recalled) {
  const recall = store.get(g.recall);
  if (!recall) throw new Error(`${g.recall} is not in the shipped recalls`);
  const { code } = store.text(g.recall);
  const about = { recall: g.recall, event: recall.event };
  if (g.look) { for (const where of g.look) add(g, where, shaped(g.format), { ...about, expect: "check", how: "the recall gives no list, only a software version" }); continue; }
  if (g.under) {
    for (const [where, serial] of Object.entries(g.under)) add(g, where, serial, { ...about, expect: "check", how: "the recall gives a serial-number limit, not a list, and this serial is below it" });
    for (const [where, serial] of Object.entries(g.over)) add(g, where, serial, { ...about, expect: "check", how: "the recall gives a serial-number limit, not a list, and this serial is above it" });
    continue;
  }
  // the serials of the recall's list, in the order it writes them
  const lines = code.split("\n"), [first, last] = g.within ?? [1, lines.length];
  const listed = [...new Set(lines.slice(first - 1, last).join("\n").split(/[\s,;]+/).map((t) => t.replace(/[.]+$/, "")).filter((t) => g.serial.test(t)))];
  if (listed.length < g.on.length * 3) throw new Error(`${g.recall}: only ${listed.length} serials read from its list`);
  g.on.forEach((where, n) => {
    const serial = listed[Math.floor(((n + 0.5) / g.on.length) * listed.length)];
    add(g, where, written(serial, g.write?.[where]), { ...about, expect: "yes", how: g.write?.[where] ? `on the list, written with ${g.write[where]}` : "on the list" });
  });
  // a serial beside a listed one that no recall about this model holds anywhere
  const find = linker(g.maker, g.model);
  const texts = store.recalls.filter((r) => find(r)).map((r) => store.text(r.number).code);
  g.off.forEach((where, n) => {
    const near = listed[Math.floor(((n + 0.25) / g.off.length) * listed.length)], digits = /\d+$/.exec(near)[0];
    let serial;
    for (let step = 1; ; step++) {
      serial = near.slice(0, -digits.length) + String(Number(digits) + step * 7).padStart(digits.length, "0");
      if (!texts.some((t) => t.includes(serial)) && !units.some((u) => u.serial === serial)) break;
    }
    const sibling = store.recalls.find((r) => r.event === recall.event && r.number !== g.recall && store.text(r.number).code.includes(serial));
    add(g, where, serial, sibling ? { ...about, expect: "check", how: `not on the list, but on ${sibling.number}, another line of the same notice` } : { ...about, expect: "no", how: "not on the list" });
  });
}
for (const [type, maker, model, owner, count, shape, where, placed] of others) {
  const find = linker(maker, model), named = find && store.recalls.find((r) => find(r));
  if (named && !placed) throw new Error(`${maker} ${model} is named by ${named.number}: the rest of the list has to be models no recall names`);
  const about = placed && { recall: placed.recall, event: store.get(placed.recall).event, expect: placed.expect, how: placed.how };
  for (let n = 0; n < count; n++) add({ type, maker, model, owner }, place(where), shaped(shape), about);
}

units.sort((a, b) => (a.type + a.where < b.type + b.where ? -1 : 1));
units.forEach((u, n) => { u.tag = "BME-" + (20001 + n); });
writeFileSync(here("hospital.json"), JSON.stringify({ name: "Sample hospital", made: store.to, units }, null, 1) + "\n");
const placed = units.filter((u) => u.placed);
console.log(`${units.length} units of ${new Set(units.map((u) => u.maker + u.model)).size} models; ${placed.length} placed against ${new Set(placed.map((u) => u.placed.event)).size} recalls:`,
  ["yes", "check", "no"].map((e) => `${placed.filter((u) => u.placed.expect === e).length} ${e}`).join(", "));
