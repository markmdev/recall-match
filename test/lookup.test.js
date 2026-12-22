import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { handler } = await import("../src/index.js");
const { recalls } = await import("../src/app/recalls.js");
const { parse } = await import("../src/matcher/parse.js");
const look = (words) => handler["recalls.search"]({ payload: { words }, context: { accountId: "dev" } });
const numbers = (hits) => hits.map((h) => h.number);

test("a recalled serial or lot typed alone finds its recall, Affected, with the recall's own line", async () => {
  for (const [serial, recall] of [["23D98124865J23", "Z-3120-2026"], ["23d98124865j23", "Z-3120-2026"], ["SN: 23D98124865J23", "Z-3120-2026"], ["ASSH-0234", "Z-2207-2026"], ["ASSH0234", "Z-2207-2026"], ["A305BP8847", "Z-3264-2026"]]) {
    const { bySerial: [found] } = await look(serial);
    assert.equal(found.hits[0]?.number, recall, serial);
    assert.equal(found.hits[0].answer, "yes", serial);
    const { text, from, to } = found.hits[0].quote;
    assert.ok(text.slice(from, to).length >= 5, `${serial}: the line marks it`);
  }
});

test("the serial just past a range is never called Affected", async () => {
  const { bySerial: [found] } = await look("A305BP8848");
  assert.ok(!numbers(found.hits).includes("Z-3264-2026"));
  assert.ok(found.hits.every((h) => h.answer === "check"));
});

test("a product's name with a number in it finds that product, and never another maker's unit with that serial", async () => {
  const lifepak = await look("LIFEPAK 15");
  assert.equal(lifepak.recalls[0].number, "Z-2065-2026");
  assert.deepEqual(lifepak.bySerial, [{ serial: "15", total: 0, hits: [], others: 0, inName: true }]);
  const ventilator = await look("Puritan Bennett 980");
  assert.equal(ventilator.total, 0);
  assert.deepEqual(ventilator.bySerial[0].hits, []);
  assert.ok(ventilator.bySerial[0].others > 0);
  const servo = await look("Servo-i 12345");
  assert.deepEqual([servo.beside, servo.bySerial[0].hits, servo.bySerial[0].others], ["Servo-i", [], 2]);
});

test("a product's name beside one of its serials is answered for the serial", async () => {
  const { bySerial, recalls } = await look("LIFEPAK 15 43166573");
  assert.deepEqual(recalls, [], "the serial's answer takes precedence over a product search");
  assert.deepEqual(bySerial.map((s) => [s.serial, s.inName, s.hits.map((h) => [h.number, h.answer])]), [["15", true, []], ["43166573", false, [["Z-2065-2026", "yes"]]]]);
});

for (const [product, serial, recall] of [
  ["Draeger Atlan A350", "ASSH-0999", "Z-2207-2026"],
  ["alaris pump", "14567890", "Z-3080-2026"],
  ["HeartSine", "11D98124865J23", "Z-3120-2026"],
]) {
  test(`an unlisted serial keeps the recalls for ${product} without claiming a serial hit`, async () => {
    const result = await look(`${product} ${serial}`);
    assert.ok(numbers(result.recalls).includes(recall), recall);
    assert.deepEqual(result.recalls, (await look(product)).recalls);
    assert.deepEqual(result.bySerial.filter((s) => !s.inName).map((s) => [s.serial, s.hits]), [[serial, []]]);
  });
}

test("a model typed without its maker keeps its recall beside an unlisted serial", async () => {
  const result = await look("A350 ASSH-0999");
  assert.deepEqual(numbers(result.recalls), ["Z-2207-2026"]);
  assert.ok(result.bySerial.every((s) => !s.total));
});

test("a model in a product name limits serial hits to that exact model", async () => {
  const { beside, bySerial: [model, serial] } = await look("Atlan A350 ASSL-0354");
  assert.equal(model.inName, true);
  assert.deepEqual(serial.hits.map((h) => [h.number, h.answer]), []);
  assert.equal(serial.others, 1);
  assert.equal(beside, "Atlan A350");
  const right = await look("Atlan A350 ASSH-0234");
  assert.deepEqual(right.bySerial[1].hits.map((h) => [h.number, h.answer]), [["Z-2207-2026", "yes"]]);
  assert.deepEqual((await look("Atlan A350XL ASSH-0234")).bySerial[1].hits.map((h) => h.number), []);
  assert.deepEqual(numbers((await look("Atlan A350")).recalls), ["Z-2207-2026"]);
});

test("a model named beside a serial also restricts hits within a multi-model recall", async () => {
  const { bySerial } = await look("Philips 722068 1047");
  const hit = bySerial[1].hits.find((h) => h.number === "Z-2225-2026");
  assert.deepEqual([hit?.model, hit?.answer, hit?.quote?.under], ["722068", "check", "722226"]);
});

test("a serial typed beside the wrong maker says another recall lists it, and typed alone finds it", async () => {
  const at = async (words) => (await look(words)).bySerial[0];
  const right = await at("heartsine 23D98124865J23"), wrong = await at("zoll 23D98124865J23");
  assert.deepEqual([numbers(right.hits), right.others], [["Z-3120-2026"], 0]);
  assert.deepEqual([numbers(wrong.hits), wrong.others], [[], 1]);
  assert.deepEqual(numbers((await at(wrong.serial)).hits), ["Z-3120-2026"]);
});

test("a maker written with an umlaut finds the recalls the FDA files without one", async () => {
  const all = numbers((await look("Draeger")).recalls);
  for (const words of ["Dräger", "Dra\u0308ger", "DRÄGER"]) assert.deepEqual(numbers((await look(words)).recalls), all, words);
  assert.deepEqual((await look("Dräger ASSH-0234")).bySerial[0].hits.map((h) => [h.number, h.answer]), [["Z-2207-2026", "yes"]]);
});

test("each of several serials is looked for, and too many are refused rather than skipped", async () => {
  const { bySerial } = await look("23D98124865J23, ZZZ99999X ASSH-0234");
  assert.deepEqual(bySerial.map((s) => [s.serial, numbers(s.hits)[0] ?? null]), [["23D98124865J23", "Z-3120-2026"], ["ZZZ99999X", null], ["ASSH-0234", "Z-2207-2026"]]);
  assert.match((await look(Array.from({ length: 21 }, (_, n) => `ZZ${10000 + n}`).join(" "))).problem, /up to 20 serials at a time\. You entered 21/);
});

test("missing serials in a pasted column never filter its other rows by product", async () => {
  for (const missing of ["unknown", "N/A, na, None, TBD, missing, -"]) {
    const { beside, bySerial } = await look(`23D98124865J23, ${missing}, ASSH-0234`);
    assert.deepEqual(bySerial.flatMap((s) => s.hits.map((h) => [s.serial, h.number, h.answer])), [
      ["23D98124865J23", "Z-3120-2026", "yes"], ["ASSH-0234", "Z-2207-2026", "yes"],
    ]);
    assert.equal(beside, "");
  }
  assert.deepEqual(numbers((await look("LIFEPAK 15 unknown")).recalls), ["Z-2065-2026"]);
});

test("words still find recalls by number, maker and product", async () => {
  assert.deepEqual(numbers((await look("Z-2207-2026")).recalls), ["Z-2207-2026"]);
  assert.ok((await look("draeger")).total > 1);
  assert.ok((await look("anesthesia workstation")).total > 0);
  assert.deepEqual((await look("draeger")).bySerial, []);
});

test("a lookup never clears a device: no hit is Not affected, whatever the number", async () => {
  for (const id of ["100000", "20250101", "0012345", "1234567", "A12345", "123456789"]) {
    for (const s of (await look(id)).bySerial) assert.ok(s.hits.every((h) => h.answer === "yes" || h.answer === "check"), id);
  }
});

test("an id a recall lists leads back to that recall, across the recalls the app ships", async () => {
  const store = recalls(), lost = [];
  let asked = 0;
  for (const r of store.recalls.filter((_, n) => n % 60 === 0)) {
    const ids = parse(store.text(r.number).code, r.product).blocks.flatMap((b) => [...b.ids]).filter((id) => id.length >= 5 && /\d/.test(id));
    if (!ids.length) continue;
    const id = ids[ids.length >> 1], { recalls: named, bySerial } = await look(id);
    asked++;
    if (![...numbers(named), ...bySerial.flatMap((s) => numbers(s.hits))].includes(r.number)) lost.push([r.number, id]);
  }
  assert.ok(asked >= 25, `${asked} recalls asked`);
  assert.deepEqual(lost, []);
});

test("a serial finds a recall the weekly check brought, on a start that hasn't read its text yet", async () => {
  const { put, ready } = await import("../src/app/db.js");
  const { line } = await import("../src/recalls/line.js");
  await ready();
  const texts = [["Z-9001-2026", "99901", "Serial numbers: QXEP1001, QXEP1002"], ["Z-9002-2026", "99902", "Serial numbers: " + Array.from({ length: 300 }, (_, n) => `QXFT${2000 + n}`).join(", ")]];
  for (const [number, event, code] of texts) {
    const made = line({ product_res_number: number, res_event_number: event, event_date_posted: "2026-12-01", recalling_firm: "Example Medical", product_description: `Example Pump, model EP-${event}`, reason_for_recall: "Example.", code_info: code }, null, { hard: false, read: false });
    const body = JSON.stringify({ code, action: "" }), half = body.length >> 1;
    await put("added_text", ["number", "part", "body"], [[number, 1, body.slice(half)], [number, 0, body.slice(0, half)]], 1);
    await put("added", ["number", "event", "line"], [[number, made.event, JSON.stringify(made)]]);
  }
  for (const [serial, number] of [["QXEP1002", "Z-9001-2026"], ["QXFT2299", "Z-9002-2026"]]) {
    const { bySerial: [found] } = await look(serial);
    assert.deepEqual(found.hits.map((h) => [h.number, h.answer]), [[number, "yes"]]);
  }
});

test("every ID in a mixed search is accounted for, including short and check-digit serials", async () => {
  const { bySerial } = await look("ASSH-0234, 386, 2025013200139, ZQ9");
  assert.deepEqual(bySerial.map((s) => s.serial), ["ASSH-0234", "386", "2025013200139", "ZQ9"]);
  for (const [i, number] of ["Z-2207-2026", "Z-2212-2026", "Z-0918-2026"].entries()) {
    const { hits, total, serial } = bySerial[i];
    assert.equal(hits.length, total);
    const hit = hits.find((h) => h.number === number);
    assert.equal(hit?.answer, "yes", serial);
    assert.equal(hit.quote.text.slice(hit.quote.from, hit.quote.to), serial);
  }
  assert.ok(!numbers(bySerial[1].hits).includes("Z-1390-2026"), "list item 386 is not a serial");
  assert.ok(!numbers(bySerial[1].hits).includes("Z-2682-2026"), "product code 0052-3046 is not a range of serials");
  assert.deepEqual(bySerial[3].hits, []);
});

test("a lot also in the product description or inside a REF barcode agrees with a targeted check", async () => {
  const lots = [["EBL10B13C", "Z-0540-2026", "M80"], ["AWS03D02E6D5", "Z-2553-2026", "ext.6.5"]];
  const { bySerial } = await look(lots.map(([id]) => id).join(", "));
  for (const [serial, number, model] of lots) {
    const { answers } = await handler["catch.ask"]({ payload: { number, model, serials: [serial] } });
    assert.equal(answers[0].answer, "yes");
    const direct = bySerial.find((s) => s.serial === serial).hits.find((h) => h.number === number);
    assert.equal(direct?.answer, answers[0].answer, serial);
    assert.equal(direct.quote.text.slice(direct.quote.from, direct.quote.to), serial);
  }
});

test("a spaced barcode in a batch does not consume the next serial", async () => {
  const barcode = "(01) 00840682102384 (10) AWS03D02E6D5";
  const { bySerial } = await look(`${barcode} ASSH-0234`);
  assert.deepEqual(bySerial.map((s) => [s.serial, s.hits[0]?.number]), [[barcode, "Z-2553-2026"], ["ASSH-0234", "Z-2207-2026"]]);
});

test("model names, recall numbers and a product GTIN alone yield no serial hits", async () => {
  for (const words of ["Z-2207-2026", "Atlan A350", "8211500", "07613327419221"]) {
    const { bySerial, recalls } = await look(words);
    if (words !== "07613327419221") assert.ok(numbers(recalls).includes("Z-2207-2026"));
    assert.deepEqual(bySerial.flatMap((s) => numbers(s.hits)), [], words);
  }
});

test("a maker's own hits come without another maker's Affected, which is counted beside them", async () => {
  const { bySerial: [found] } = await look("Baxter 12345");
  assert.deepEqual([found.hits.map((h) => [h.number, h.answer]), found.others], [[["Z-0151-2027", "check"]], 1]);
  assert.ok((await look("12345")).bySerial[0].hits.some((h) => h.number === "Z-2625-2026" && h.answer === "yes"));
});

test("short IDs match list entries without matching fragments of a product or longer serial", async () => {
  const store = recalls(), number = "Z-9982-2026";
  store.add({ number, product: "Example infusion pump", firm: "Example" }, { code: "Model: 238-6500\nSerial numbers: F8, 00386, KD-238" });
  const { bySerial } = await look("F8 386 238 6500");
  assert.deepEqual(bySerial.map((s) => [s.serial, s.hits.find((h) => h.number === number)?.answer]), [
    ["F8", "yes"], ["386", "yes"], ["238", undefined], ["6500", undefined],
  ]);
});

test("a full batch reads the recall once and answers every serial in order", async (t) => {
  const store = recalls(), number = "Z-9981-2026", text = store.text;
  const ids = Array.from({ length: 20 }, (_, n) => "AB" + (2000 + n));
  store.add({ number, product: "Sample pump model MP1", firm: "Example" }, { code: "Serial numbers: " + ids.join(", ") });
  let reads = 0;
  store.text = (n) => { if (n === number) reads++; return text(n); };
  t.after(() => { store.text = text; });
  const { bySerial } = await look(ids.join(", "));
  assert.equal(reads, 1);
  assert.deepEqual(bySerial.map((s) => [s.serial, s.hits.find((h) => h.number === number)?.answer]), ids.map((id) => [id, "yes"]));
});

test("all Stryker bed serials lead back to the recall in batches of up to 20", async () => {
  const number = "Z-0918-2026";
  const ids = recalls().text(number).code.split("Serial Numbers:")[1].match(/\d{13}/g);
  assert.equal(ids.length, 294);
  const found = [];
  for (let i = 0; i < ids.length; i += 20) {
    const { bySerial } = await look(ids.slice(i, i + 20).join(", "));
    found.push(...bySerial.filter((s) => s.hits.some((h) => h.number === number && h.answer === "yes")).map((s) => s.serial));
  }
  assert.deepEqual(ids.filter((id) => !found.includes(id)), []);
});

test("numeric IDs share a list without inheriting another unit's lot or serial label", () => {
  const { blocks: [block] } = parse("Serial numbers:\n81111111\n81111112\nLot numbers:\n81111112\n81111113");
  assert.deepEqual([...block.kinds], [
    ["81111111", new Set(["serial"])],
    ["81111112", new Set(["serial", "lot"])],
    ["81111113", new Set(["lot"])],
  ]);
});
