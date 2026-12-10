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
  // the wildcard is what code can't read, so this text is decided by the model's reading alone
  const flagged = { code: "Model Number: 11327600. Serial Numbers: 180550, XXXXX. Software Versions VE40B and VE50B.", reading };
  const [a] = ask(artis, flagged, "11327600", [{ serial: "180550" }]);
  assert.equal(a.by, "model");
  assert.equal(a.answer, "check");
  const plain = { ...flagged, reading: { ...reading, products: [{ ...reading.products[0], condition: "" }] } };
  const [b] = ask(artis, plain, "11327600", [{ serial: "180550" }]);
  assert.deepEqual([b.answer, b.by], ["yes", "model"]);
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

// Z-1017-2026: "CMSC Model Number/Model Number/Serial Numbers/SID/UDI code:" heads rows such as
// "MRT-3020/4A	MEXL-3020/5D	5DB2152002	30058153	(01)04987670102615(21)4AA2152001".
test("a table header joining several fields doesn't make its rows a model's name", () => {
  assert.deepEqual(answers("Z-1017-2026", "MRT-3020/MEXL-3020", "(01)04987670102615(21)4AA2152001", "4AA2152001", "5DB2152002", "4AA2152002"), ["check", "check", "yes", "no"]);
});

test("a barcode's serial is matched only against serials, and its lot only against lots", () => {
  const pump = { product: "Example Pump" }, listed = { code: "Serial numbers: 111111, 222222" };
  const got = ask(pump, listed, "Example Pump", [{ serial: "(01)00840094455993(21)999999(10)111111" }, { serial: "(01)00840094455993(21)111111(10)999999" }, { serial: "(01)00840094455993(10)111111" }]);
  assert.deepEqual(got.map((a) => a.answer), ["no", "yes", "check"]);
  assert.match(why(got[2].answer, got[2].quote, "x"), /^The barcode has no serial \(21\), and the recall lists this model by serial/);
  // Z-2968-2026: "Serial Numbers:131-2-00580 through 262-3-20277"
  assert.deepEqual(answers("Z-2968-2026", "222S", "(01)01061303186165(21)131-2-00579(10)131-2-00580", "(01)01061303186165(21)131-2-00580", "(01)01061303186165(10)131-2-00580"), ["no", "yes", "check"]);
  // Z-3334-2026: "Lot: 1826666"
  assert.deepEqual(answers("Z-3334-2026", "40122716", "(01)00840420109705(21)1826666(10)1826667", "(01)00840420109705(10)1826666", "(01)00840420109705(21)1826666"), ["no", "yes", "check"]);
});

// Z-1113-2026: "(2) Model Number: 722222; System Product Name: Azurion 3 M15; UDI-DI: 00884838099210;" and
// "(9) Model Number: 722229; System Product Name: Azurion 3 M12; UDI-DI: 00884838116726; Serial Numbers: 5, 9, ..."
test("a barcode whose product code the recall gives another product is looked at, naming both codes", () => {
  const [other, own] = asked("Z-1113-2026", "Azurion 3 M12", "(01)00884838099210(21)5", "(01)00884838116726(21)5");
  assert.equal(other.answer, "check");
  assert.equal(other.quote.kind, "gtin");
  assert.match(why(other.answer, other.quote, "x"), /00884838099210, is not the one the recall gives this model/);
  assert.match(other.quote.text, /0088483809920[0-9]|00884838116726/);
  assert.equal(own.answer, "yes");
  // Z-2283-2026 gives no product code of its own beside the model: a barcode isn't held to one
  assert.equal(answers("Z-2283-2026", "CI-1601-04", "(01)00840094455993(11)260220(17)290228(21)2225150")[0], "yes");
});

test("a limit decides only inside its own product's lot or serial clause", () => {
  const pump = (product, code, ...ids) => ask({ product }, { code }, "Example Pump", ids.map((serial) => ({ serial }))).map((a) => a.answer);
  assert.deepEqual(pump("Example Pump and Other Pump", "Model: Example Pump\nSerial numbers: 1111, 2222\nModel: Other Pump\nSerial numbers >= 6000", "6000", "2222"), ["check", "yes"]);
  for (const id of ["123/456", "123-ABC"]) assert.deepEqual(pump("Example Pump", "Model: Example Pump\nSerial numbers <= " + id, "123", id), ["check", "yes"]);
  const limit = "All serial numbers less than or equal to 5000";
  assert.deepEqual(pump("Example Pump", "Model: Example Pump; " + limit, "5000", "4999"), ["yes", "check"]);
  assert.deepEqual(pump("Example Pump software version 1.0", limit, "5000"), ["check"]);
  assert.deepEqual(pump("Example Pump", "Model: Example Pump; " + limit + "; Software Version: 1.0", "5000"), ["check"]);
  assert.deepEqual(pump("Example Pump", "Model: Example Pump; Serial numbers less than 5000", "5000"), ["check"]);
  // Z-0897-2026 gives each gown its own limit ("CT5505T ALL LOT NUMBERS LESS THAN OR EQUAL TO 22GASN043"): the family
  // name alone doesn't say which product's limit holds
  assert.deepEqual(answers("Z-0897-2026", "ChemoPlus", "22GASN043"), ["check"]);
  assert.deepEqual(answers("Z-0897-2026", "CT5505T", "22GASN043"), ["yes"]);
  // Z-0151-2027: "Product Code: 3122011 ... Lot/Serial Number: Greater than or equal to:  8001716", two spaces and all
  assert.deepEqual(answers("Z-0151-2027", "3122011", "8001716"), ["yes"]);
  // Z-0112-2027: "TMS-6016 Operator's Manual up to and including revision 11.0": a manual's revision, not a unit's id
  assert.deepEqual(answers("Z-0112-2027", "TMS-6016", "revision", "11.0"), ["check", "check"]);
});

test("every answer's reader fits the column it is kept in", () => {
  const all = [
    ...asked("Z-1017-2026", "MRT-3020/MEXL-3020", "(01)04987670102615(21)4AA2152001", "4AA2152002"),
    ...asked("Z-1113-2026", "Azurion 3 M12", "(01)00884838099210(21)5", "(01)00884838116726(21)5"),
    ...asked("Z-2968-2026", "222S", "(01)01061303186165(10)131-2-00580", "(01)01061303186165(21)200-2-10000"),
    ...asked("Z-0151-2027", "3122005", "8104548", "(01)00887761981928(21)8104548"),
  ];
  for (const a of all) assert.ok(a.by.length <= 60, a.by);
});

test("a limit narrowed by anything else in its clause is a person's call, with the narrowing quoted", () => {
  const pump = (code) => ask({ product: "Example Pump" }, { code }, "Example Pump", [{ serial: "5000" }])[0];
  for (const code of [
    "Model: Example Pump; All serial numbers less than or equal to 5000 except units already corrected",
    "Model: Example Pump; All serial numbers less than or equal to 5000, excluding refurbished units",
    "Model: Example Pump; All serial numbers less than or equal to 5000 other than loaners",
    "Model: Example Pump; All serial numbers less than or equal to 5000 unless already serviced",
    "Serial numbers not including refurbished units: less than or equal to 5000",
  ]) {
    const a = pump(code);
    assert.equal(a.answer, "check", code);
    assert.match(a.quote.text.slice(a.quote.from, a.quote.to), /except|excluding|other than|unless|not including/, code);
  }
  assert.equal(pump("Model: Example Pump; All serial numbers less than or equal to 5000").answer, "yes");
});

test("ids a list writes in pairs keep their label's kind, so a barcode's serial finds them", () => {
  const list = { code: "Serial numbers: AB12 CD34, EF56 GH78, IJ90 KL12, MN34 OP56" };
  const got = ask({ product: "Example Pump" }, list, "Example Pump", [{ serial: "(01)00840094455993(21)AB12CD34" }, { serial: "AB12CD34" }, { serial: "(01)00840094455993(10)AB12CD34" }]);
  assert.deepEqual(got.map((a) => a.answer), ["yes", "yes", "check"]);
});
