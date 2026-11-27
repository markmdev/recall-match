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
    ["check", { ...limit, side: "at", covers: true }],
  ]);
});

test("no arithmetic when the products the model names each have their own limit", () => {
  assert.deepEqual(limits("Z-0151-2027", "LIKORALL 242 ES", "8104547"), [["check", undefined]]);
});
