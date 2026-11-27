import { ledgerStandIn } from "./ledger.js";

const LEDGER = "https://recall-match-ledger.markmorgan-dev.workers.dev";
process.env.LEDGER_KEY ??= "the app's key, stood in";
export const ledger = { fetch: ledgerStandIn({ APP_KEY: process.env.LEDGER_KEY, ADMIN_KEY: "this Mac's key, stood in" }) };
export const fetch = (url, options) => (url.startsWith(LEDGER + "/") ? ledger.fetch(url, options) : globalThis.fetch(url, options));
