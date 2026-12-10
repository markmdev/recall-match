import assert from "node:assert/strict";
import { test } from "node:test";
import { measure } from "../measure/run.js";
import { decide } from "../src/matcher/decide.js";

// The labels were written by hand from each recall's own text, before the matcher ran on its set. These are the
// counts the published numbers rest on, as measured on 14 November 2026: a change to the matcher that moves one of
// them has to be looked at, not waved through. Set 1 moved on 10 December 2026: two numbers the labels clear (a
// GMDN code and a catalog number written after a model label) are no longer read as serials in the recall's text.
test("the three hand-labelled sets come out as they were measured", () => {
  const tallies = Object.fromEntries(measure().map((r) => [r.set, r.tally]));
  assert.deepEqual(tallies, {
    1: { "yes yes": 107, "yes check": 1, "no no": 75, "no check": 7, "check check": 5 },
    2: { "yes yes": 79, "yes check": 1, "no no": 58, "no check": 5, "no yes": 1, "check check": 12 },
    3: { "yes yes": 77, "no no": 43, "no check": 7, "check check": 14, "check yes": 1 },
  });
});

const answer = (code, model, id, desc = "") => decide({ code, desc }, model, id).answer;

test("a unit the recall names is never cleared", () => {
  assert.equal(answer("Model 300. Serial No. 1000 to 1690.", "300", "1345"), "yes");
  assert.equal(answer("Model 300. Serial No. 1000 to 1690.", "300", "1690"), "yes");
  assert.equal(answer("Model 300. Serial No. 1000 to 1690.", "300", "1691"), "no");
  // a hyphen inside an id is part of the id, not a range
  assert.equal(answer("Model K7. Serial Nos. 021725-20339, 120924-06125", "K7", "021725-20339"), "yes");
  assert.equal(answer("Model K7. Serial Nos. 021725-20339, 120924-06125", "K7", "021725-20340"), "no");
  // the regulator's slips: punctuation inside an id, a leading zero dropped
  assert.equal(answer("Model G5. Serial numbers: G31259, G-33126, G35641", "G5", "G33126"), "yes");
  assert.equal(answer("Model BX. Lot 0231961695", "BX", "231961695"), "yes");
});

test("a condition that no list can decide goes to a person, and another model is left alone", () => {
  assert.equal(answer("Model V2. Software versions 3.6.1 and lower.", "V2", "88213"), "check");
  assert.equal(answer("Model V2. For Lot Numbers, see Attachment F.", "V2", "88213"), "check");
  assert.equal(answer("Model V2. Serial No. 1000 to 1690.", "V9", "1345"), "no");
});

// Both found on the sample hospital, against real recalls (Z-2735-2026 and Z-1614-2026).
test("a limit in words or signs is a condition, never a list of one", () => {
  const text = "Catalog Number: Astral 150\nUDI-DI code: 00619498270033\nSerial Numbers:\nAstral Ventilator-Serial numbers < 22241440282";
  assert.equal(answer(text, "Astral 150", "22231107455"), "check");
  assert.equal(answer("Product Code: 3122005\nLot/Serial Number: Greater than or equal to 8104548", "3122005", "8200000"), "check");
});

test("all serial numbers of one software version is a unit to look at", () => {
  assert.equal(answer("All Model No.; All UDI; All Serial No.", "Trilogy Evo", "TV280121997", "Trilogy Evo, Software Version 1.05.15.00. Continuous ventilator."), "check");
  assert.equal(answer("Model Number: LVP-0004;\nAll Serial/Lot Numbers:", "LVP-0004", "70012345", "Infusion System, Large Volume Pump, Model Number: LVP-0004"), "yes");
});
