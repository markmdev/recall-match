// A later copy of the recalls may ship a recall the site already paid to have read, without a reading of its own. The
// site's reading counts on it only while the FDA's lot and serial text is the very text that was read.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { kvs } = await import("../ui/dev/forge/kvs.js");
const { ready, rows } = await import("../src/app/db.js");
const { codeHash, fresh, recalls, textOf } = await import("../src/app/recalls.js");

const READ = { products: [{ models: ["SITE READING"], all: true, ids: [], ranges: [] }], short: true };

test("a site's reading carries over to a newly shipped copy of the same text, and never to a changed one", async () => {
  await kvs.delete("schema");
  await ready();
  const store = recalls();
  const [same, changed, legacy] = store.recalls.filter((r) => r.hard && r.read).slice(0, 3);
  // The new copy ships these three without a reading, as a refresh with readings still to buy would.
  for (const line of [same, changed, legacy]) {
    const { code, action } = store.text(line.number);
    store.add(line, { code, action });
    line.read = false;
  }
  await rows("INSERT INTO readings (number, code_hash, body) VALUES (?, ?, ?), (?, ?, ?)",
    same.number, codeHash(store.text(same.number).code), JSON.stringify({ reading: READ }),
    changed.number, codeHash("the text as it read when the site's model read it"), JSON.stringify({ reading: READ }));
  // An older version kept the reading inside its own copy of the text.
  await rows("INSERT INTO added (number, event, line) VALUES (?, ?, ?)", legacy.number, legacy.event, JSON.stringify({ ...legacy, shard: undefined, read: true }));
  await rows("INSERT INTO added_text (number, part, body) VALUES (?, 0, ?)", legacy.number, JSON.stringify({ code: store.text(legacy.number).code, action: "", reading: READ }));

  await fresh();
  assert.equal(store.get(same.number).read, true);
  assert.deepEqual((await textOf(same.number)).reading, READ);
  assert.equal(store.get(changed.number).read, false, "a changed text is read again, never given an older reading");
  assert.equal((await textOf(changed.number)).reading, undefined);
  assert.equal(store.get(legacy.number).read, true);
  assert.deepEqual((await textOf(legacy.number)).reading, READ);
});
