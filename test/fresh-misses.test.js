import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask, check, link } from "../src/check/check.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const answers = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial }))).map((a) => a.answer);
const linkTo = (maker, model, number) => link([{ maker, model }], store.recalls).find((l) => l.recall === number);
const checked = async (unit, number, confirmed = false) => {
  const key = `${unit.maker}\u0001${unit.model}\u0001${number}`;
  const { answers: all } = await check([{ id: "1", ...unit }], store.recalls, (n) => store.text(n), new Map(confirmed ? [[key, "confirmed"]] : []));
  return all.filter((a) => a.recall === number).map((a) => a.answer);
};

test("Werfen's analyzers link to the recalls the FDA files under Instrumentation Laboratory", async () => {
  assert.equal(linkTo("Werfen", "GEM Premier 7000", "Z-2822-2026")?.kind, "exact");
  assert.deepEqual(await checked({ maker: "Werfen", model: "GEM Premier 7000", serial: "26012065" }, "Z-2822-2026"), ["yes"]);
  assert.deepEqual(await checked({ maker: "Werfen", model: "GEM Premier 7000", serial: "26012066" }, "Z-2822-2026"), ["no"]);
});

test("a maker the list writes with a word more than the FDA's firm still links", async () => {
  assert.equal(linkTo("Spectral Instruments Imaging", "Lago X", "Z-2939-2026")?.kind, "exact");
  assert.deepEqual(await checked({ maker: "Spectral Instruments Imaging", model: "Lago X", serial: "LX0231" }, "Z-2939-2026"), ["yes"]);
});

test("a rotor the list calls SW 40 Ti is offered for the FDA's ROTOR ASSY-SW40, and once confirmed goes to a person, as the recall covers it only in five centrifuges", async () => {
  assert.equal(linkTo("Beckman Coulter", "SW 40 Ti", "Z-0201-2027")?.kind, "loose");
  assert.deepEqual(await checked({ maker: "Beckman Coulter", model: "SW 40 Ti", serial: "25U15500" }, "Z-0201-2027", true), ["check"]);
});

test("a serial written with the P the recall says a package's serial may end in is the listed serial", () => {
  assert.deepEqual(answers("Z-1942-2026", "PRT-01185-000", "152917P", "152917", "152920P"), ["yes", "yes", "no"]);
});

test("a serial a recall of the same maker lists for another product goes to a person", async () => {
  assert.deepEqual(await checked({ maker: "Philips", model: "Achieva 3.0T", serial: "38066" }, "Z-1967-2026"), ["check"]);
  assert.deepEqual(await checked({ maker: "Philips", model: "Achieva 3.0T", serial: "38067" }, "Z-1967-2026"), []);
});

test("Werfen's GEM Premier 5000 goes to a person on the line that recalls the wand used with it", async () => {
  assert.deepEqual(await checked({ maker: "Werfen", model: "GEM Premier 5000", serial: "18093307" }, "Z-2821-2026"), ["check"]);
});

test("a list's model with a generation after the recall's model is offered for it", () => {
  assert.equal(linkTo("Olympus", "UHI-4", "Z-1352-2026")?.kind, "loose");
});

test("a serial listed under the recall's other model goes to a person", () => {
  assert.deepEqual(answers("Z-3307-2026", "Ingenia Blue Seal SE", "56001", "53002"), ["check", "yes"]);
});

test("a serial that is only the start of one the recall lists, cut where the recall's first lines end, is not taken for a listed serial", async () => {
  assert.deepEqual(await checked({ maker: "Safeguard US Operating", model: "Duty Kit 9", serial: "PBO0010" }, "Z-0081-2027"), []);
});

test("a model the list shortens to a short brand word and its number still links to the recall that spells it out", () => {
  assert.equal(linkTo("Instrumentation Laboratory", "GEM 7000", "Z-2822-2026")?.kind, "loose");
});

test("a unit's serial that a recall of the same maker gives as a model number is not taken for a listed serial", async () => {
  assert.deepEqual(await checked({ maker: "Philips", model: "Achieva 3.0T", serial: "782113" }, "Z-1967-2026"), []);
});

test("a serial a recall of the same maker lists far down its list goes to a person too", async () => {
  assert.deepEqual(await checked({ maker: "Philips", model: "Achieva 3.0T", serial: "74033" }, "Z-3314-2026"), ["check"]);
});
