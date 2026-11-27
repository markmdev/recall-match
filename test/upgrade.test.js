import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { handler } = await import("../src/index.js");
const { kvs } = await import("../ui/dev/forge/kvs.js");
const { rows } = await import("../src/app/db.js");
const call = (name, payload = {}) => handler[name]({ payload, context: { accountId: "dev" } });

test("a site whose records were made before the records table opens its start page and its records", async () => {
  for (const ddl of [
    "CREATE TABLE IF NOT EXISTS added (number VARCHAR(20) PRIMARY KEY, event VARCHAR(16), line MEDIUMTEXT)",
    "CREATE TABLE IF NOT EXISTS added_text (number VARCHAR(20) NOT NULL, part INT NOT NULL, body MEDIUMTEXT, PRIMARY KEY (number, part))",
    "CREATE TABLE IF NOT EXISTS classes (number VARCHAR(20) PRIMARY KEY, class VARCHAR(4))",
  ]) await rows(ddl);
  await kvs.set("schema", "2");
  const home = await call("home");
  assert.equal(home.records, 0);
  assert.deepEqual(await call("records"), []);
});
