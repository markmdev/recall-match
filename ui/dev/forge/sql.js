// Forge SQL's few calls over SQLite in memory. The app's statements read the same in both.
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(":memory:");
const statement = (query) => {
  let params = [];
  const self = {
    bindParams: (...values) => { params = values.map((v) => v ?? null); return self; },
    execute: async () => {
      const made = db.prepare(query);
      return { rows: /^\s*select/i.test(query) ? made.all(...params).map((row) => ({ ...row })) : (made.run(...params), []) };
    },
  };
  return self;
};
export default { prepare: statement };
// Forge's runner runs each named migration once, in order, and skips those that ran before.
const queued = [], applied = new Set();
export const migrationRunner = { enqueue: (name, ddl) => { queued.push([name, ddl]); return migrationRunner; }, run: async () => { for (const [name, ddl] of queued.splice(0)) if (!applied.has(name)) { db.exec(ddl); applied.add(name); } } };
