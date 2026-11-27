import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask } from "../src/check/check.js";
import { why } from "../src/check/words.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const asked = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial })));
const answers = (...q) => asked(...q).map((a) => a.answer);
const lines = (...q) => asked(...q).map((a) => [a.answer, a.quote?.kind, a.quote && a.quote.text.slice(a.quote.from, a.quote.to)]);
const said = (...q) => asked(...q).map((a) => why(a.answer, a.quote, a.unit.serial));

test("two serials the FDA joined with a full stop are both on the list", () => {
  assert.deepEqual(answers("Z-2723-2026", "Plum Duo", "50006339", "50006341"), ["yes", "yes"]);
  assert.deepEqual(answers("Z-3236-2026", "781341", "84346", "84377"), ["yes", "yes"]);
  assert.deepEqual(answers("Z-1948-2026", "AFR-00001", "0012794870", "0012794871"), ["yes", "yes"]);
});

test("a dotted number that stands alone is one serial, not two", () => {
  const made = ask({ product: "Example Pump" }, { code: "Model: Example Pump\nSerial No: 12345.67890" }, "Example Pump", [{ serial: "12345" }, { serial: "67890" }]);
  assert.deepEqual(made.map((a) => a.answer), ["check", "check"]);
});

test("a serial a list doesn't name is shown the list's nearest serial", () => {
  assert.deepEqual(lines("Z-2723-2026", "Plum Duo", "50006340"), [["no", "nearest", "50006339"]]);
  assert.deepEqual(lines("Z-1645-2026", "8015", "14609979"), [["no", "nearest", "14609978"]]);
  assert.deepEqual(lines("Z-2065-2026", "LIFEPAK 15", "43166574"), [["no", "nearest", "43166573"]]);
  assert.ok(asked("Z-2723-2026", "Plum Duo", "50000222")[0].quote);
  assert.deepEqual(lines("Z-3189-2026", "Aisys", "APWF00171"), [["no", "nearest", "APWF00170"]]);
});

test("a range code can't compare is shown", () => {
  assert.deepEqual(lines("Z-3262-2026", "P3255A08", "A200BP5000"), [["check", "condition", "A171BP3769 - B057BP6765"]]);
});

test("a serial that is only the start of a longer number on the list is not under another product", () => {
  assert.deepEqual(lines("Z-3192-2026", "Et Control", "801011276"), [["check", "within", "801011276"]]);
  assert.deepEqual(lines("Z-0286-2027", "Mini C-Arm", "VC0110"), [["check", "elsewhere", "VC0110"]]);
});

test("a lot is called a lot", () => {
  assert.deepEqual(said("Z-1202-2026", "60320010100", "67505739", "32067505739001"), [
    "Lot 67505739 is on the recall's list:",
    "Serial 32067505739001 is on the recall's list:",
  ]);
});

test("a model named only beside its catalog number is quoted from its own list", () => {
  const [a] = ask({ product: "Pump Alpha (1001); Pump Beta (2002)" }, { code: "Model: 1001\nSerials: 10000\nModel: 2002\nSerials: 10000, 10002" }, "Pump Beta", [{ serial: "10001" }]);
  assert.deepEqual([a.answer, a.quote.kind, a.quote.line], ["no", "nearest", 4]);
});
