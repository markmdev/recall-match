import assert from "node:assert/strict";
import test from "node:test";
import { alike, notices, paragraphs, stopsShort } from "../ui/src/alike.js";
import { device } from "../ui/src/device.js";

const line = (number, event, product, action) => ({ number, event, product, action });

test("a ward reads one notice for each recall event, with every line it covers and the maker's whole text", () => {
  const long = "Consignees were notified by letter. ".repeat(20) + "Only use the device under permanent supervision.";
  const read = notices([
    line("Z-1-2026", "1", "Meter A. Model No: 1.", long), line("Z-2-2026", "1", "Meter A. Model No: 2.", long.replace(/ /g, "  ")), line("Z-3-2026", "1", "Meter B. Model No: 3.", long),
    line("Z-4-2026", "2", "Meter A. Model No: 1.", long),
  ]);
  assert.deepEqual(read.map((n) => [n.event, n.devices]), [
    ["1", [{ name: "Meter A", numbers: ["Z-1-2026", "Z-2-2026"] }, { name: "Meter B", numbers: ["Z-3-2026"] }]],
    ["2", [{ name: "Meter A", numbers: ["Z-4-2026"] }]],
  ]);
  assert.equal(read[0].action, long);
});

test("two instructions under one event stay two notices", () => {
  assert.equal(notices([line("Z-1-2026", "1", "Meter", "Stop using it."), line("Z-2-2026", "1", "Meter", "Update it.")]).length, 2);
});

test("units stand together only under the same answer, reason and quote", () => {
  const quote = { kind: "condition", in: "code", text: "Software Versions: All versions", from: 0, to: 8, line: 1, lines: 1 };
  const unit = (id, answer, quote) => ({ unit: { id, serial: "S" + id }, answer, quote });
  const listed = { kind: "listed", in: "code", text: "S4 S5", from: 0, to: 2, line: 1, lines: 1 };
  const groups = alike([unit(1, "check", quote), unit(2, "check", { ...quote }), unit(3, "check", { ...quote, line: 2 }), unit(4, "yes", listed), unit(5, "yes", listed)]);
  assert.deepEqual(groups.map((g) => g.map((u) => u.unit.id)), [[1, 2], [3], [4], [5]], "a reason that names the serial is that unit's own");
});

test("a recall is titled with its device's name", () => {
  assert.equal(device("StatStrip Glucose Hospital Meter System. Model No: 63685. Glucose test system."), "StatStrip Glucose Hospital Meter System");
  assert.equal(device("Resmed Astral 100/150 Resmed Astral 100/50 is a ventilator system."), "Resmed Astral 100/150");
  assert.equal(device("B. Braun Hemodialysis Bloodlines, LOW VOL. Model Number: B3"), "B. Braun Hemodialysis Bloodlines, LOW VOL");
  assert.equal(device("PRO+ 40 MRS SURFACE, mattress for use whenever a patient moves or is…"), "PRO+ 40 MRS SURFACE, mattress for use whenever a patient moves or is…");
  assert.equal(device("1. CAMHB W/LHB, MANUAL. 2. BRUCELLA BROTH"), "1. CAMHB W/LHB, MANUAL");
});

test("the maker's text keeps its paragraphs, and a line broken inside a sentence runs on", () => {
  assert.equal(paragraphs("1. Give a copy to all users within your \n\nfacilities that use the meter.\n2. Reply  by email. "), "1. Give a copy to all users within your facilities that use the meter.\n\n2. Reply by email.");
});

test("a text openFDA cut at 2,000 characters is known from one that ends", () => {
  assert.equal(stopsShort("a".repeat(2000)), true);
  assert.equal(stopsShort("a".repeat(1999) + "."), false);
  assert.equal(stopsShort("Short, no full stop"), false);
});
