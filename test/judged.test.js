// Cases two outside reviewers tried on "Try to catch it out" on 10 December 2026, each against the recall's own words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ask } from "../src/check/check.js";
import { why } from "../src/check/words.js";
import { openStore } from "../src/recalls/store.js";

const store = openStore((name) => readFileSync(new URL(`../recalls/${name}`, import.meta.url)));
const asked = (number, model, ...serials) => ask(store.get(number), store.text(number), model, serials.map((serial) => ({ serial })));
const answers = (...args) => asked(...args).map((a) => a.answer);
const marked = (a) => a.quote.text.slice(a.quote.from, a.quote.to);

// Z-3203-2026: "3045-0026 / No UDI / Lots 12WAHA 12WAHB HOHE HOVX / 3045-0028 / No UDI / Lots 13VAW 13VAWA /
// 3045-0030 / No UDI / Lots BIYIE HNZY": each catalog number heads its own lots.
test("a lot under another catalog heading of the notice is never Affected for this one", () => {
  const [other, own] = asked("Z-3203-2026", "3045-0028", "12WAHA", "13VAW");
  assert.equal(own.answer, "yes");
  assert.equal(other.answer, "check");
  assert.equal(other.quote.kind, "elsewhere");
  assert.equal(other.quote.under, "3045-0026");
  assert.deepEqual(answers("Z-3203-2026", "3045-0030", "12WAHA", "BIYIE"), ["check", "yes"]);
  assert.deepEqual(answers("Z-3203-2026", "3045-0026", "12WAHA", "13VAW"), ["yes", "check"]);
});

// Z-0429-2027, posted after the shipped year, as the FDA's server gives it.
const artis = { product: "ARTIS icono biplane. Model Number: 11327600." };
const artisText = { code: "Model Number: 11327600. UDI-DI: 4056869063317. Serial Numbers: 180550, 180546, 180569. Software Versions VE40B and VE50B." };

test("a listed serial whose product is limited to a software version is a unit to look at, with the version marked", () => {
  const [listed, not] = ask(artis, artisText, "11327600", [{ serial: "180550" }, { serial: "180551" }]);
  assert.equal(listed.answer, "check");
  assert.equal(listed.quote.listed, true);
  assert.equal(marked(listed), "Software Versions VE40B and VE50B.");
  assert.match(why(listed.answer, listed.quote, "180550"), /^Serial 180550 is on the recall's list, but only for units that meet this condition/);
  assert.equal(not.answer, "check");
  assert.equal(not.quote.listed, undefined);
});

test("a model's reading that lists a serial under a condition sends it to a person too", () => {
  const reading = { short: true, products: [{ models: ["11327600"], all: false, ids: ["180550"], ranges: [], condition: "Software Versions VE40B and VE50B" }] };
  const flagged = { code: "Model Number: 11327600. Serial Numbers: 180550 (see attachment) Software Versions VE40B and VE50B.", reading };
  assert.equal(ask(artis, flagged, "11327600", [{ serial: "180550" }])[0].answer, "check");
});

// Z-3320-2026: the whole lot and serial text is "UDI: 00849436000723".
test("a notice with no unit-level identifiers still shows its product line, and a typed UDI is called a UDI", () => {
  const [udi, serial] = asked("Z-3320-2026", "P5-TEE", "00849436000723", "VLV240019");
  assert.deepEqual([udi.answer, serial.answer], ["check", "check"]);
  assert.equal(serial.quote.kind, "noids");
  assert.equal(serial.quote.text, "UDI: 00849436000723");
  assert.match(why(serial.answer, serial.quote, "VLV240019"), /^No unit-level identifiers in this notice/);
  assert.equal(marked(udi), "00849436000723");
  assert.match(why(udi.answer, udi.quote, "00849436000723"), /^00849436000723 is the product's UDI, not a unit's serial/);
});

// Z-1113-2026: "(5) Model Number: 722225; ... (9) Model Number: 722229; System Product Name: Azurion 3 M12; ...
// Serial Numbers: 5, 9, 32, 40, 35, 31, 33;" under "Software Version Number: R3.1;".
test("a list's item number is never quoted as a serial, nor a digit of a software version", () => {
  const [five] = asked("Z-1113-2026", "Azurion 3 M12", "5");
  assert.equal(five.answer, "yes");
  assert.equal(five.quote.text, "Serial Numbers: 5, 9, 32, 40, 35, 31, 33;");
  assert.deepEqual(answers("Z-1113-2026", "722229", "4", "1", "9"), ["no", "no", "yes"]);
  for (const a of asked("Z-1113-2026", "722229", "4", "1")) assert.doesNotMatch(a.quote.text, /^\(\d+\)|R3\.1/);
});

// Z-2968-2026: "Serial Numbers:131-2-00580 through 262-3-20277".
test("a serial inside a range of three-part serials is looked at, its written ends are Affected", () => {
  const [inside, low, high, past] = asked("Z-2968-2026", "222S", "200-2-10000", "131-2-00580", "262-3-20277", "262-3-20278");
  assert.deepEqual([inside.answer, low.answer, high.answer, past.answer], ["check", "yes", "yes", "no"]);
  assert.equal(inside.quote.kind, "groups");
  assert.equal(marked(inside), "131-2-00580 through 262-3-20277");
  assert.match(why(inside.answer, inside.quote, "200-2-10000"), /131-2-00580 < 200-2-10000 < 262-3-20277/);
});

test("a limit the recall's words include names its own lot or serial", () => {
  // Z-1227-2026: "All lots including and manufactured after 24F0077CA"
  assert.deepEqual(answers("Z-1227-2026", "106697", "24F0077CA", "24F0078CA", "24F0076CA"), ["yes", "check", "check"]);
  // Z-0151-2027: "Product Code: 3122005 ... Lot/Serial Number: Greater than or equal to 8104548"
  assert.deepEqual(answers("Z-0151-2027", "3122005", "8104548", "8104547"), ["yes", "check"]);
  // Z-0897-2026: "CT5500T ALL LOT NUMBERS LESS THAN OR EQUAL TO 22GASN045"; CT5502T's own limit is 22GASN044
  assert.deepEqual(answers("Z-0897-2026", "CT5500T", "22GASN045", "22GASN046"), ["yes", "check"]);
  assert.notEqual(answers("Z-0897-2026", "CT5502T", "22GASN045")[0], "yes");
  const [lot] = asked("Z-1227-2026", "106697", "24F0077CA");
  assert.equal(lot.quote.kind, "inclusive");
  assert.match(why(lot.answer, lot.quote, "24F0077CA"), /^Lot 24F0077CA is the recall's own limit/);
});

test("a limit with another condition in its sentence stays a person's call", () => {
  // Z-3090-2026: "Expiration dates prior to and including October 20, 2027 (lot numbers from 64553F up to and including 68912F)"
  assert.deepEqual(answers("Z-3090-2026", "FGS-0635", "68912F"), ["check"]);
});

// Z-2283-2026: "(01)00840094455993(11)260220(17)290228(21)2225150", one of its UDI codes.
test("a full barcode typed as the serial is read for its serial", () => {
  const [full, near] = asked("Z-2283-2026", "CI-1601-04", "(01)00840094455993(11)260220(17)290228(21)2225150", "2225142");
  assert.equal(full.answer, "yes");
  assert.equal(full.read, "2225150");
  assert.equal(marked(full), "2225150");
  assert.match(why(full.answer, full.quote, "(01)00840094455993(11)260220(17)290228(21)2225150"), /^Serial 2225150, read from the barcode, is on the recall's list/);
  assert.equal(near.answer, "no");
});

test("the answers both reviewers called right stay as they were", () => {
  // Z-3334-2026: "Lot: 1826666, Distributed: 18-Aug-2025 through 09-Apr-2026"
  assert.deepEqual(answers("Z-3334-2026", "40122716", "1826666", "1826667"), ["yes", "no"]);
  // Z-0120-2027: "All serial numbers."
  assert.deepEqual(answers("Z-0120-2027", "Lago X", "LX200047"), ["yes"]);
  // Z-0320-2027: "All Lots/UDI: 00816270020125"
  assert.deepEqual(answers("Z-0320-2027", "20005715", "N550-00470"), ["yes"]);
  // Z-0122-2027: "All Serial Numbers: UDI: 00855573007792, 00855573007006"
  assert.deepEqual(answers("Z-0122-2027", "PRT-00490-001", "VC004712"), ["yes"]);
  // Z-1113-2026: "(10) ... Azurion 3 M15 ... Serial Numbers: 25, 54, 50 ..."; "(11) ... Azurion 5 M12 ... Serial Numbers: 62, 7, 8 ..."
  assert.deepEqual(answers("Z-1113-2026", "Azurion 3 M15", "25"), ["yes"]);
  assert.deepEqual(answers("Z-1113-2026", "Azurion 5 M12", "7"), ["yes"]);
});
