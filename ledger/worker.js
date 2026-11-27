import { DurableObject } from "cloudflare:workers";

export const CAP_USD = 19;

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS holds (id INTEGER PRIMARY KEY, at TEXT NOT NULL, recall TEXT NOT NULL, most REAL NOT NULL, usd REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS book (key TEXT PRIMARY KEY, value REAL NOT NULL)");
  }

  value(key) {
    return this.sql.exec("SELECT value FROM book WHERE key = ?", key).toArray()[0]?.value ?? 0;
  }

  total() {
    const { spent, held } = this.sql.exec("SELECT COALESCE(SUM(usd), 0) AS spent, COALESCE(SUM(CASE WHEN usd IS NULL THEN most END), 0) AS held FROM holds").one();
    const start = this.value("start");
    return { usd: start + spent + held, start, spent, held, cap: CAP_USD, off: this.value("off") === 1 };
  }

  hold(recall, most) {
    return this.ctx.storage.transactionSync(() => {
      const now = this.total();
      if (now.off) return { ok: false, why: "off" };
      if (now.usd + most > CAP_USD) return { ok: false, why: "budget" };
      const id = this.sql.exec("INSERT INTO holds (at, recall, most) VALUES (?, ?, ?) RETURNING id", new Date().toISOString(), recall, most).one().id;
      return { ok: true, hold: id };
    });
  }

  settle(hold, usd) {
    this.sql.exec("UPDATE holds SET usd = ? WHERE id = ? AND usd IS NULL", usd, hold);
    return { ok: true };
  }

  set(key, value) {
    this.sql.exec("INSERT INTO book (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
    return this.total();
  }
}

const same = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let k = 0; k < a.length; k++) diff |= a.charCodeAt(k) ^ b.charCodeAt(k);
  return diff === 0;
};

const answer = (body, status = 200) => Response.json(body, { status });
const money = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 100;

export default {
  async fetch(request, env) {
    const key = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const app = same(key, env.APP_KEY), admin = same(key, env.ADMIN_KEY);
    if (!app && !admin) return answer({ error: "not allowed" }, 401);
    const ledger = env.LEDGER.get(env.LEDGER.idFromName("every site"));
    const { pathname } = new URL(request.url);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    if (pathname === "/total" && request.method === "GET") return answer(await ledger.total());
    if (app && pathname === "/hold" && request.method === "POST") {
      if (!money(body.most) || typeof body.recall !== "string" || body.recall.length > 40) return answer({ error: "a hold takes a recall number and the most it can cost" }, 400);
      return answer(await ledger.hold(body.recall, body.most));
    }
    if (app && pathname === "/settle" && request.method === "POST") {
      if (!Number.isInteger(body.hold) || !money(body.usd)) return answer({ error: "a settle takes the hold and what it cost" }, 400);
      return answer(await ledger.settle(body.hold, body.usd));
    }
    if (admin && request.method === "POST" && (pathname === "/off" || pathname === "/on")) return answer(await ledger.set("off", pathname === "/off" ? 1 : 0));
    if (admin && pathname === "/start" && request.method === "POST") {
      if (!money(body.usd)) return answer({ error: "start takes the dollars Atlassian has billed so far" }, 400);
      return answer(await ledger.set("start", body.usd));
    }
    return answer({ error: "no such thing" }, 404);
  },
};
