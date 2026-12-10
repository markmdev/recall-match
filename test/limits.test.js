import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask } from "../src/check/check.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const asked = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial })));
const limits = (number, model, ...serials) => asked(number, model, ...serials).map((a) => [a.answer, a.quote?.limit]);

test("a serial set against the recall's upper limit is still a person's call, with the arithmetic done", () => {
  const limit = { op: "<", value: "22241440282" };
  assert.deepEqual(limits("Z-2735-2026", "Astral 150", "22231107455", "22251620118", "22241440282"), [
    ["check", { ...limit, side: "below", covers: true }],
    ["check", { ...limit, side: "above", covers: false }],
    ["check", { ...limit, side: "at", covers: false }],
  ]);
});

test("a serial set against the recall's lower limit", () => {
  const limit = { op: ">=", value: "8104548" };
  assert.deepEqual(limits("Z-0151-2027", "3122005", "8104547", "8200000", "8104548"), [
    ["check", { ...limit, side: "below", covers: false }],
    ["check", { ...limit, side: "above", covers: true }],
    // "Greater than or equal to 8104548" names 8104548 itself: no ordering question
    ["yes", undefined],
  ]);
});

test("no arithmetic when the products the model names each have their own limit", () => {
  assert.deepEqual(limits("Z-0151-2027", "LIKORALL 242 ES", "8104547"), [["check", undefined]]);
});

const made = (product, code, model, serial) => ask({ product }, { code }, model, [{ serial }])[0].quote?.limit;

test("no arithmetic on a limit that isn't on the serial number", () => {
  assert.equal(made("Example Pump", "Software Version: less than 5", "Example Pump", "123456"), undefined);
  assert.equal(made("Example Pump", "Model: Example Pump\nCharacters 2 8 < 2707658", "Example Pump", "123456"), undefined);
});

test("no arithmetic on a limit the recall negates", () => {
  assert.equal(made("Example Pump", "Model: Example Pump\nSerial numbers not greater than 5000", "Example Pump", "1234"), undefined);
});

test("a model named only beside its catalog number is held to its own limit, not another product's", () => {
  assert.deepEqual(made("Example Pump, catalog 1002; Other Pump, catalog 1001", "Model: 1001\nSerial numbers < 100\nModel: 1002\nSerial numbers < 200", "Example Pump", "150"), { op: "<", value: "200", side: "below", covers: true });
});

test("no arithmetic on a limit that is only the start of a longer code", () => {
  assert.equal(made("Example Pump", "Model: Example Pump\nSerial numbers < 123/456", "Example Pump", "1234"), undefined);
  assert.equal(made("Example Pump", "Model: Example Pump\nSerial numbers < 123-ABC", "Example Pump", "1234"), undefined);
});

test("no arithmetic when the recall's condition says more than the limit", () => {
  assert.equal(made("Example Pump", "Model: Example Pump\nSerial numbers < 5000, except those ending in 123", "Example Pump", "1123"), undefined);
});
