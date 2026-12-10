import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask, check } from "../src/check/check.js";
import { modelsNamed } from "../src/check/models.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const answers = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial }))).map((a) => a.answer);

test("a dash with no spaces between two numbers of one shape is a range", () => {
  assert.deepEqual(answers("Z-2954-2026", "5546068", "0768", "768", "0003-1533", "1534"), ["yes", "yes", "yes", "no"]);
  assert.deepEqual(answers("Z-0542-2026", "DI-60", "65000", "CN65000", "60500", "59999"), ["yes", "yes", "yes", "no"]);
});

test("under a label for one number, two numbers with a dash may be one lot, so a number between them goes to a person", () => {
  assert.deepEqual(answers("Z-1006-2026", "76339", "30", "25-45", "46"), ["check", "yes", "no"]);
});

test("a range is matched without its hyphens and spaces, as a list is", () => {
  assert.deepEqual(answers("Z-3264-2026", "PRO+", "A305-BP8846", "A305BP 8845", "A305BP8848"), ["yes", "yes", "no"]);
});

test("a serial of four characters is the same serial with or without its hyphen", () => {
  assert.deepEqual(answers("Z-0076-2027", "3105-400-030", "A026", "A055"), ["yes", "no"]);
});

test("a lot field of software versions, or a list of a part's serials, goes to a person", () => {
  assert.deepEqual(answers("Z-0089-2027", "CNS-6201", "01234"), ["check"]);
  assert.deepEqual(answers("Z-2357-2026", "2082663-001", "HDHT50123"), ["check"]);
});

test("a serial nobody knew is looked at, never cleared", () => {
  assert.deepEqual(answers("Z-2207-2026", "Atlan A350", "N/A", "unknown", "0", "see tag", "ASSH-0255"), ["check", "check", "check", "check", "no"]);
});

test("a model the recall doesn't name is its own answer", () => {
  assert.deepEqual(answers("Z-1645-2026", "Alaris 8015", "14609978"), ["unnamed"]);
  assert.deepEqual(answers("Z-1645-2026", "8015", "14609978"), ["yes"]);
});

test("a serial on another line of the same notice is looked at", async () => {
  const lines = ["Z-2207-2026", "Z-2208-2026"].map((n) => store.get(n));
  const units = [{ id: "OR 2", maker: "Draeger", model: "Atlan A350", serial: "ASSH-0245" }, { id: "OR 1", maker: "Draeger", model: "Atlan A350", serial: "ASSH-0255" }];
  const { answers: said } = await check(units, lines, (n) => store.text(n));
  const of = (id) => said.filter((a) => a.unit.id === id).map((a) => `${a.recall} ${a.answer}`);
  assert.deepEqual(of("OR 2"), ["Z-2207-2026 check"]);
  assert.deepEqual(of("OR 1"), ["Z-2207-2026 no"]);
});

test("the form offers a model wherever the recall names one", () => {
  const offered = (number) => modelsNamed(store.get(number).product, store.text(number).code);
  assert.ok(offered("Z-1645-2026").includes("8015"));
  assert.ok(offered("Z-3090-2026").includes("FGS-0635"));
  assert.ok(offered("Z-0936-2026").includes("M204441"));
});

// "Serial Numbers:131-2-00580 through 262-3-20277": the end is read whole, though "2-00580" looks like a date. A
// serial between the ends is a unit to look at, since nothing says the maker counts across the first two groups.
test("a date pattern inside a serial doesn't cut a range's end short", () => {
  assert.deepEqual(answers("Z-2968-2026", "Blanketrol II", "200-1-12345", "131-2-00580", "262-3-20277", "300-1-12345"), ["check", "yes", "yes", "no"]);
});
