// What a paid reading may cost, and the ledger that keeps the paid refresh under one total across all its runs.
//
// A reading is one Messages API request, with no retry and no continuation, so its worst case is one request's. It is
// priced before it starts, from the model's list price (https://platform.claude.com/docs/en/about-claude/pricing):
// - input: every byte of the prompt and the system prompt, with OVERHEAD for the request's own framing. A token is at
//   least one byte, so bytes bound tokens. Each input token is priced as a one-hour cache write, twice the base
//   price, the most an input token can cost.
// - output: the request's max_tokens, MAX_OUT, with no extended thinking. The longest shipped answer is about 70 KB.
// That reservation is charged to data/spend.json before the request starts. When the request ends it is replaced by
// the cost of the usage the API reported, if that is a positive amount no larger than the reservation. A request
// that reported no usage (refused, cut off, unreadable) keeps the reservation. A cost above it is charged as reported
// and stops the run, since the bound it was priced on did not hold.
import { closeSync, existsSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

/** Dollars per million tokens. Haiku 5.5 is priced at its over-100,000-token rate, the higher of its two. */
export const PRICES = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-haiku-5-5": { input: 0.5, output: 2.5 },
  "claude-fable-5-2": { input: 8, output: 40 },
};
export const MODEL = "claude-sonnet-5-5";
export const MAX_OUT = 64000;
export const OVERHEAD = 4096;
export const SYSTEM = "You read the lot and serial text of FDA medical device recalls and answer only in the JSON asked for.";

const MICRO = 1e6;     // the ledger counts millionths of a dollar, so sums don't drift
export const dollars = (micro) => `$${(micro / MICRO).toFixed(2)}`;

/** The most one request with this prompt can cost on this model, in millionths of a dollar. */
export function reservation(prompt, model) {
  const price = PRICES[model];
  const tokensIn = Buffer.byteLength(prompt) + Buffer.byteLength(SYSTEM) + OVERHEAD;
  return Math.ceil(tokensIn * price.input * 2 + MAX_OUT * price.output);
}

/** Checks the run's options before anything starts. Returns them in millionths of a dollar, or throws. */
export function options({ budget, each, model, limit, dry }) {
  if (!PRICES[model]) throw new Error(`--model must be one of ${Object.keys(PRICES).join(", ")}: the budget is priced from its list price.`);
  if (!(Number.isInteger(limit) && limit > 0)) throw new Error("--limit must be a whole number above 0.");
  if (!(Number.isFinite(each) && each > 0)) throw new Error("--each must be a number of dollars above 0.");
  if (!dry && !(Number.isFinite(budget) && budget > 0)) throw new Error("Say the most to spend in all, across every run, with --budget, in dollars above 0.");
  return { budget: Math.floor(budget * MICRO), each: Math.floor(each * MICRO) };
}

/**
 * What the usage a Messages response reported costs, in dollars, at list price: cache writes at twice the input
 * price, the most they can cost, and cache reads at the input price. null when the usage isn't whole token counts.
 */
export function costOf(usage, model) {
  const counts = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].map((name) => usage?.[name] ?? 0);
  if (!usage || !counts.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  const [input, output, written, read] = counts, price = PRICES[model];
  return ((input + read) * price.input + written * price.input * 2 + output * price.output) / MICRO;
}

/** What to charge for a finished request, from the cost of the usage it reported. */
export function settle(reported, reserved) {
  if (typeof reported !== "number" || !Number.isFinite(reported) || reported <= 0) return { charged: reserved, trusted: false };
  const micro = Math.ceil(reported * MICRO);
  return micro > reserved ? { charged: micro, over: true } : { charged: micro, trusted: true };
}

/**
 * The spend file every run reads first. Requests are written to it before they start, so a run that dies keeps
 * their reservations counted. Only one run may hold it at a time, and holding it reads it again.
 */
export class Ledger {
  constructor(path) {
    this.path = path;
    this.lock = `${path}.lock`;
    this.load();
  }

  load() {
    this.data = { requests: [] };
    if (!existsSync(this.path)) return;
    const kept = JSON.parse(readFileSync(this.path, "utf8"));    // an unreadable ledger stops the run: it never counts as $0
    if (!Array.isArray(kept.requests) || kept.requests.some((r) => !Number.isSafeInteger(r.charged) || r.charged < 0)) {
      throw new Error(`${this.path} isn't a spend ledger this script wrote; it won't guess what was spent.`);
    }
    this.data = kept;
  }

  get spent() { return this.data.requests.reduce((n, r) => n + r.charged, 0); }
  get unsettled() { return this.data.requests.filter((r) => r.state === "running").length; }

  hold() {
    try { closeSync(openSync(this.lock, "wx")); } catch {
      throw new Error(`${this.lock} says another reading run is spending. If none is, delete that file and run again.`);
    }
    this.held = true;
    // What was read before the lock may be stale: another run could have spent and let go since.
    try { this.load(); } catch (error) { this.release(); throw error; }
  }

  release() { if (this.held) rmSync(this.lock, { force: true }); this.held = false; }

  save() {
    this.data.spent = this.data.requests.reduce((n, r) => n + r.charged, 0) / MICRO;
    writeFileSync(`${this.path}.next`, JSON.stringify(this.data, null, 1) + "\n");
    renameSync(`${this.path}.next`, this.path);
  }

  /** Charges a request's reservation before it starts; returns the entry to settle. */
  charge(number, model, reserved) {
    const entry = { number, model, at: new Date().toISOString(), reserved, charged: reserved, reported: null, state: "running" };
    this.data.requests.push(entry);
    this.save();
    return entry;
  }

  finish(entry, reported) {
    const cost = settle(reported, entry.reserved);
    Object.assign(entry, { reported: typeof reported === "number" ? reported : null, charged: cost.charged, state: "done" });
    this.save();
    return cost;
  }
}
