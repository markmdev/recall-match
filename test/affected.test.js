import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask } from "../src/check/check.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const answers = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial }))).map((a) => a.answer);

test("in a recall of many products, the answer comes only from the products the model names", () => {
  assert.deepEqual(answers("Z-0151-2027", "LIKORALL 242 ES", "6605000", "2500", "9000500", "430000"), ["check", "check", "check", "yes"]);
});

test("a range the model read is a range only where the text puts a to or a dash between its ends", () => {
  assert.deepEqual(answers("Z-3012-2026", "4-000-0061", "2000000"), ["check"]);
});

test("a range never wins over a condition beside it", () => {
  assert.deepEqual(answers("Z-3193-2026", "5430-30151", "940600"), ["check"]);
});

test("all the serials of a lot, followed by the list: the list decides", () => {
  assert.deepEqual(answers("Z-3213-2026", "ShortCut", "SC919", "SC922", "SC955"), ["yes", "no", "no"]);
});

test("a product's heading inside a list of serials is not a serial", () => {
  assert.deepEqual(answers("Z-3120-2026", "SAM 350P", "450P", "SAM", "22D91164357L22"), ["check", "check", "yes"]);
});

test("a model the product description names takes the catalog numbers written beside it there", () => {
  assert.deepEqual(answers("Z-2065-2026", "LIFEPAK 15", "43166573", "43166574"), ["yes", "no"]);
  assert.deepEqual(answers("Z-0286-2027", "Mini C-Arm", "6A0110", "VC0110"), ["yes", "check"]);
});

test("a range the text writes as between one number and another", () => {
  assert.deepEqual(answers("Z-2463-2026", "260127", "202714", "205051"), ["yes", "no"]);
});

test("a range the model read whose ends code can't compare leaves the unit to a person", () => {
  assert.deepEqual(answers("Z-0357-2027", "IntelePACS", "PACS-4-14-1-R100"), ["check"]);
});
