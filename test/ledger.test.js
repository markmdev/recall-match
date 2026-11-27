import assert from "node:assert/strict";
import { test } from "node:test";
import "../ui/dev/hooks.mjs";

const { ledgerStandIn } = await import("../ui/dev/forge/ledger.js");

function site() {
  const fetch = ledgerStandIn({ APP_KEY: "app-key", ADMIN_KEY: "admin-key" });
  const call = async (path, key, body) => {
    const response = await fetch("https://ledger.test" + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + key }, body: body && JSON.stringify(body) });
    return { status: response.status, ...(await response.json()) };
  };
  return { call, hold: (most, recall = "Z-0001-2027") => call("/hold", "app-key", { recall, most }) };
}

test("only the app's key and this Mac's key are let in, and only this Mac's key switches it off or sets the start", async () => {
  const { call } = site();
  assert.equal((await call("/total", "someone-else")).status, 401);
  assert.equal((await call("/total", "")).status, 401);
  assert.equal((await call("/off", "app-key", {})).status, 404);
  assert.equal((await call("/start", "app-key", { usd: 0 })).status, 404);
  assert.equal((await call("/hold", "admin-key", { recall: "Z-0001-2027", most: 0.1 })).status, 404);
});

test("what is held and spent across every site never passes $19", async () => {
  const { call, hold } = site();
  await call("/start", "admin-key", { usd: 18.7 });
  assert.equal((await hold(0.16)).ok, true);
  assert.deepEqual(await hold(0.16), { status: 200, ok: false, why: "budget" });
  const { usd } = await call("/total", "admin-key");
  assert.ok(Math.abs(usd - 18.86) < 1e-9);
});

test("many calls at once get no more than the budget holds", async () => {
  const { call, hold } = site();
  const answers = await Promise.all(Array.from({ length: 200 }, () => hold(0.16)));
  assert.equal(answers.filter((a) => a.ok).length, Math.floor(19 / 0.16));
  assert.ok((await call("/total", "app-key")).usd <= 19);
});

test("a call counts what it cost once settled, and the most it could have cost until then", async () => {
  const { call, hold } = site();
  const { hold: id } = await hold(0.16);
  assert.ok(Math.abs((await call("/total", "app-key")).usd - 0.16) < 1e-9);
  await call("/settle", "app-key", { hold: id, usd: 0.02 });
  await call("/settle", "app-key", { hold: id, usd: 0.5 });
  assert.ok(Math.abs((await call("/total", "app-key")).usd - 0.02) < 1e-9);
});

test("switched off, no site may spend", async () => {
  const { call, hold } = site();
  await call("/off", "admin-key", {});
  assert.deepEqual(await hold(0.01), { status: 200, ok: false, why: "off" });
  await call("/on", "admin-key", {});
  assert.equal((await hold(0.01)).ok, true);
});
