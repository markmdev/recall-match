// A site that ran the version before: its tables lack the columns this one adds, and a unit "Not found" closed its task.
import assert from "node:assert/strict";
import test from "node:test";
import "../ui/dev/hooks.mjs";

const { kvs } = await import("../ui/dev/forge/kvs.js");
const { rows } = await import("../src/app/db.js");

test("a site from before: a task closed as Not found is open again with its search kept, the recall it closed is open again, and its record stays as made", async () => {
  // The tables as the last version made them, with what it kept.
  for (const ddl of [
    "CREATE TABLE IF NOT EXISTS tasks (unit_id VARCHAR(64) NOT NULL, event VARCHAR(16) NOT NULL, recall VARCHAR(20), answer VARCHAR(6), issue_key VARCHAR(32), issue_id VARCHAR(32), opened_at VARCHAR(32), due VARCHAR(10), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32), PRIMARY KEY (unit_id, event))",
    "CREATE TABLE IF NOT EXISTS kept_tasks (list VARCHAR(140) NOT NULL, unit_id VARCHAR(64) NOT NULL, event VARCHAR(16) NOT NULL, recall VARCHAR(20), answer VARCHAR(6), issue_key VARCHAR(32), issue_id VARCHAR(32), opened_at VARCHAR(32), due VARCHAR(10), outcome VARCHAR(24), note TEXT, closed_by VARCHAR(190), closed_at VARCHAR(32), PRIMARY KEY (list, unit_id, event))",
    "CREATE TABLE IF NOT EXISTS closed (event VARCHAR(16) PRIMARY KEY, closed_at VARCHAR(32), closed_by VARCHAR(190))",
    "CREATE TABLE IF NOT EXISTS kept_closed (list VARCHAR(140) NOT NULL, event VARCHAR(16) NOT NULL, closed_at VARCHAR(32), closed_by VARCHAR(190), PRIMARY KEY (list, event))",
    "CREATE TABLE IF NOT EXISTS records (event VARCHAR(16) NOT NULL, closed_at VARCHAR(32) NOT NULL, closed_by VARCHAR(190), list VARCHAR(190), sample TINYINT, body MEDIUMTEXT, PRIMARY KEY (event, closed_at))",
  ]) await rows(ddl);
  const T = "unit_id, event, recall, answer, issue_key, issue_id, opened_at, due, outcome, note, closed_by, closed_at";
  await rows(`INSERT INTO tasks (${T}) VALUES ('u1', '98001', 'Z-1000-2026', 'yes', 'RM-1', '1', '2026-11-20', '2026-11-27', 'missing', 'Not on 4 East.', 'Dana Whitfield', '2026-11-21T10:00:00.000Z'), ('u2', '98002', 'Z-1001-2026', 'yes', 'RM-2', '2', '2026-11-20', '2026-11-27', 'removed', '', 'Dana Whitfield', '2026-11-21T10:00:00.000Z')`);
  await rows(`INSERT INTO kept_tasks (list, ${T}) VALUES ('7:1', 'u3', '98003', 'Z-1002-2026', 'yes', 'CE-3', '3', '2026-11-20', '2026-11-27', 'missing', 'Gone.', 'Dana Whitfield', '2026-11-21T10:00:00.000Z')`);
  await rows("INSERT INTO closed (event, closed_at, closed_by) VALUES ('98001', '2026-11-22', 'Dana Whitfield'), ('98002', '2026-11-22', 'Dana Whitfield')");
  await rows("INSERT INTO kept_closed (list, event, closed_at, closed_by) VALUES ('7:1', '98003', '2026-11-22', 'Dana Whitfield')");
  await rows("INSERT INTO records (event, closed_at, closed_by, list, sample, body) VALUES ('98001', '2026-11-22', 'Dana Whitfield', 'The sample hospital', 1, '{}')");
  await kvs.set("schema", "4");
  const { ready } = await import("../src/app/db.js");
  await ready();

  assert.deepEqual({ ...(await rows("SELECT outcome, note, closed_by, searched_note, searched_by, searched_at FROM tasks WHERE unit_id = 'u1'"))[0] },
    { outcome: null, note: null, closed_by: null, searched_note: "Not on 4 East.", searched_by: "Dana Whitfield", searched_at: "2026-11-21T10:00:00.000Z" });
  assert.equal((await rows("SELECT outcome FROM tasks WHERE unit_id = 'u2'"))[0].outcome, "removed");
  assert.equal((await rows("SELECT outcome FROM kept_tasks WHERE unit_id = 'u3'"))[0].outcome, null);
  assert.deepEqual((await rows("SELECT event FROM closed")).map((c) => c.event), ["98002"]);
  assert.equal((await rows("SELECT * FROM kept_closed")).length, 0);
  assert.equal((await rows("SELECT * FROM records")).length, 1);
  // A second start changes nothing more.
  await kvs.set("schema", "4");
  await ready();
  assert.equal((await rows("SELECT searched_note FROM tasks WHERE unit_id = 'u1'"))[0].searched_note, "Not on 4 East.");
});
