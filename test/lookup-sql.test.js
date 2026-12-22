import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { default: sql } = await import("@forge/sql");
const { handler } = await import("../src/index.js");
const { put, ready } = await import("../src/app/db.js");
const { allTexts, fresh, keepText, recalls } = await import("../src/app/recalls.js");

test("weekly multi-megabyte lists load in bounded SQL responses for search and a single recall", async (t) => {
  await ready();
  const prepare = sql.prepare, sizes = [];
  t.mock.method(sql, "prepare", (query) => {
    const statement = prepare(query), execute = statement.execute;
    statement.execute = async () => {
      const result = await execute();
      const bytes = Buffer.byteLength(JSON.stringify(result));
      assert.ok(bytes < 4 * 1024 * 1024, `Forge SQL refused ${bytes} bytes for ${query}`);
      sizes.push(bytes);
      return result;
    };
    return statement;
  });
  const added = new Map();
  for (const [source, number] of [["Z-1020-2026", "Z-9950-2026"], ["Z-1645-2026", "Z-9951-2026"]]) {
    const line = { ...recalls().get(source), number, shard: undefined };
    const text = recalls().text(source);
    assert.ok(text.code.length > 4 * 1024 * 1024);
    added.set(number, text);
    await keepText(number, text);
    await put("added", ["number", "event", "line"], [[number, line.event, JSON.stringify(line)]]);
  }
  const unicode = { code: "Lots: QX7004", action: "未".repeat(680_000) };
  const extra = { number: "Z-9952-2026", event: "9952", product: "Sample pump", firm: "Example" };
  added.set(extra.number, unicode);
  await keepText(extra.number, unicode);
  await put("added", ["number", "event", "line"], [[extra.number, extra.event, JSON.stringify(extra)]]);
  await fresh();
  for (const number of added.keys()) assert.equal(recalls().ready(number), false);
  const store = await allTexts();
  for (const [number, text] of added) assert.deepEqual(store.text(number), text);
  const { bySerial: [{ hits }] } = await handler["recalls.search"]({ payload: { words: "ASSH-0234" } });
  assert.ok(hits.some((h) => h.number === "Z-2207-2026" && h.answer === "yes"));
  const cold = await import("../src/app/recalls.js?single");
  await cold.fresh();
  for (const [number, text] of added) assert.deepEqual(await cold.textOf(number), text);
  t.diagnostic(`Largest SQL response: ${Math.max(...sizes)} bytes`);
  assert.ok(Math.max(...sizes) < 1_500_000);
});
