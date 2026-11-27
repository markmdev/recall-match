import { DatabaseSync } from "node:sqlite";
import worker, { Ledger } from "../../../ledger/worker.js";

export function ledgerStandIn(keys) {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query, ...values) => {
    const statement = db.prepare(query), rows = statement.columns().length ? statement.all(...values) : (statement.run(...values), []);
    return { toArray: () => rows, one: () => rows[0] };
  } };
  const transactionSync = (work) => { db.exec("BEGIN"); try { const out = work(); db.exec("COMMIT"); return out; } catch (error) { db.exec("ROLLBACK"); throw error; } };
  const ledger = new Ledger({ storage: { sql, transactionSync } }, {});
  const env = { ...keys, LEDGER: { idFromName: () => "every site", get: () => ledger } };
  return (url, options = {}) => worker.fetch(new Request(url, options), env);
}
