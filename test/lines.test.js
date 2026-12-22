import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask } from "../src/check/check.js";
import { modelsNamed } from "../src/check/models.js";
import { why } from "../src/check/words.js";
import { parse } from "../src/matcher/parse.js";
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

test("a serial written inside a barcode after a model's number is quoted where it stands", () => {
  assert.deepEqual(lines("Z-1091-2026", "722063", "122"), [["yes", "listed", "122"]]);
  assert.match(asked("Z-1091-2026", "722063", "122")[0].quote.text, /722063 \(\(01\)00884838085275\(21\)122,/);
  assert.deepEqual(lines("Z-2170-2026", "722221", "181"), [["yes", "listed", "181"]]);
  assert.deepEqual(lines("Z-2951-2026", "Hamilton", "00487"), [["yes", "listed", "00487"]]);
});

test("a model can only claim the serials inside its own barcode group, even when the reading pools models", () => {
  for (const [number, model, serial, gtin, other, outside, otherGtin] of [
    ["Z-2225-2026", "722068", "455", "00884838085367", "722226", "1047", "00884838099272"],
    ["Z-2170-2026", "722221", "181", "00884838099203", "722229", "22", "00884838116726"],
    ["Z-1091-2026", "722063", "122", "00884838085275", "722221", "181", "00884838099203"],
  ]) {
    const code = store.text(number).code;
    for (const [owner, id, product] of [[model, serial, gtin], [other, outside, otherGtin]]) {
      const [hit] = asked(number, owner, id);
      assert.equal(hit.answer, "yes", `${number} ${owner} ${id}`);
      const before = `(01)${product}(21)`;
      assert.equal(code.slice(hit.quote.start - before.length, hit.quote.end), before + id);
      assert.equal(hit.quote.text.slice(hit.quote.from, hit.quote.to), id);
    }
    const [miss] = asked(number, model, outside);
    assert.equal(miss.answer, "check", `${number} ${model} ${outside}`);
    assert.deepEqual([miss.quote.kind, miss.quote.under, miss.quote.text.slice(miss.quote.from, miss.quote.to)], ["elsewhere", other, model]);
    assert.ok(!miss.quote.listed, "a pooled reading cannot say this serial is on the model's list under a condition");
  }
});

test("barcode field labels and the letters SN inside a serial are distinct from the serial itself", () => {
  for (const [number, model, serial, gtin] of [
    ["Z-2225-2026", "722234", "21", "00884838116771"],
    ["Z-2891-2026", "722027", "1", "00884838054196"],
    ["Z-2225-2026", "722224", "SN13", "00884838099258"],
  ]) {
    const [{ answer, quote }] = asked(number, model, serial);
    assert.equal(answer, "yes");
    const before = `(01)${gtin}(21)`;
    assert.equal(quote.text.slice(quote.from - before.length, quote.to), before + serial);
  }
});

test("every Affected answer shows a line, across the recalls the app ships", () => {
  const bare = [];
  let affected = 0;
  for (const r of store.recalls) {
    const text = store.text(r.number), parsed = parse(text.code, r.product);
    const ids = [...new Set(parsed.blocks.flatMap((b) => [...b.ids, ...b.ranges.flat().slice(0, 2)]).concat((text.reading?.products ?? []).flatMap((p) => (p.ids ?? []).map(String))))].filter((id) => /\d/.test(id));
    const units = [0, ids.length >> 1, ids.length - 1].filter((n) => ids[n]).map((n) => ({ serial: ids[n] }));
    for (const model of modelsNamed(r.product, text.code).slice(0, 1)) for (const a of ask(r, text, model, units, parsed)) {
      if (a.answer !== "yes") continue;
      affected++;
      if (!a.quote?.text || a.quote.to <= a.quote.from) bare.push(`${r.number} ${model} ${a.unit.serial}`);
    }
  }
  assert.ok(affected > 800, `${affected} Affected answers`);
  assert.deepEqual(bare, []);
});

test("an Affected answer with no line to show says so, and never ends on a colon", () => {
  assert.equal(why("yes", null, "122"), "Serial 122 is on the recall's list, but its line couldn't be shown here.");
});
