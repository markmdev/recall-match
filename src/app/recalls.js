// The recalls the app answers from, inside Forge: the copy that ships with it, read from the files packed beside
// the function, and what the weekly check kept since in Forge SQL.
//
// What the weekly check keeps of a later recall, in an order a cut-off write can't spoil:
//   added_text   the FDA's own texts, written in full before the line that points at them, and never deleted
//   readings     a reading by Atlassian's model (or that it was asked and couldn't read), one row, with a hash of
//                the lot and serial text it read
//   added        the recall's line, written last
// A start finds a reading whose line doesn't say so yet, and a text left missing or cut short by an older version is
// fetched again from openFDA, which is free: neither needs the model again.
import { fetch } from "@forge/api";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { kvs } from "@forge/kvs";
import { has } from "../matcher/parse.js";
import { openStore } from "../recalls/store.js";
import { put, ready, rows } from "./db.js";
import { fdaPage } from "./tasks.js";

const PART = 200_000;
export const codeHash = (code) => createHash("sha1").update(code).digest("hex");

let store;
export function recalls() {
  store ??= openStore((name) => readFileSync(`./recalls/${name}`));
  return store;
}

/** Keeps a later recall's texts in parts a statement can carry: every part is written before a part left over from before goes. */
export async function keepText(number, text) {
  const body = JSON.stringify(text), parts = Math.ceil(body.length / PART);
  await put("added_text", ["number", "part", "body"], Array.from({ length: parts }, (_, n) => [number, n, body.slice(n * PART, n * PART + PART)]), 1);
  await rows("DELETE FROM added_text WHERE number = ? AND part >= ?", number, parts);
  return parts;
}

/** A later recall's texts, fetched again from openFDA: for one whose kept texts are missing or cut short. */
async function fetchAgain(number) {
  const response = await fetch(`https://api.fda.gov/device/recall.json?search=${encodeURIComponent(`product_res_number:"${number}"`)}&limit=1`);
  if (!response.ok) throw new Error(`The app's copy of ${number}'s text is incomplete, and the FDA's server answered ${response.status} when asked for it again. The next check asks again.`);
  const [r] = (await response.json()).results ?? [];
  if (!r) throw new Error(`The app's copy of ${number}'s text is incomplete, and the FDA's server no longer has it.`);
  const text = { code: r.code_info ?? "", action: r.action ?? "" };
  await keepText(number, text);
  return text;
}

/** What a site's own reading says of a recall: { reading } or { asked }, and the hash of the text it read. */
const siteReading = (row) => ({ ...JSON.parse(row.body), hash: row.code_hash });

/**
 * The same, with what the weekly check added since: newer recalls, classes the FDA published later, and the site's
 * readings. A reading the site paid for counts on the shipped copy's own line too, when a later copy ships the same
 * recall without one and with the very text that was read; a changed text is never given an older reading.
 */
export async function fresh() {
  const store = recalls();
  const [added, classes, readings, short] = await Promise.all([
    rows("SELECT line FROM added"), rows("SELECT number, class FROM classes"), rows("SELECT number, code_hash, body FROM readings"),
    rows("SELECT number FROM added a WHERE NOT EXISTS (SELECT 1 FROM added_text t WHERE t.number = a.number)"),
  ]);
  const lines = added.map((row) => JSON.parse(row.line));
  for (const line of lines) store.add(line);
  for (const c of classes) if (store.get(c.number)) store.get(c.number).class = c.class;
  for (const { number } of short) await fetchAgain(number);
  for (const row of readings) {
    const line = store.get(row.number), kept = siteReading(row);
    if (!line) continue;
    if (line.shard === undefined) {
      // Another start may have bought this reading after this one took the recall's text in: the text it holds
      // gets the reading first, on the same terms textOf gives it, so the line is never read with a text that isn't.
      const held = store.ready(row.number) ? store.text(row.number) : null;
      if (held && kept.reading && !held.reading && kept.hash === codeHash(held.code)) store.add(line, { ...held, reading: kept.reading });
      if (kept.reading) line.read = true; else line.asked = true;
    } else if (line.hard && !line.read && kept.reading && kept.hash === codeHash(store.text(row.number).code)) {
      store.add(line, { ...store.text(row.number), reading: kept.reading });
      line.read = true;
    }
  }
  // A reading an older version kept inside the text, for a recall a later copy now ships without one.
  for (const line of lines) {
    const shipped = store.get(line.number);
    if (shipped.shard === undefined || !line.read || !shipped.hard || shipped.read) continue;
    const old = await siteText(line.number);
    if (old?.reading && old.code === store.text(line.number).code) {
      store.add(shipped, { ...store.text(line.number), reading: old.reading });
      shipped.read = true;
    }
  }
  return store;
}

async function siteText(number) {
  return (await siteTexts([number])).get(number);
}

function whole(parts) {
  if (!parts.length || parts.includes(undefined)) return null;
  try {
    return JSON.parse(parts.join(""));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

export const known = async () => {
  if (!(await kvs.get("schema"))) return recalls();
  await ready();
  return fresh();
};

export const checkedUpTo = (store, week) => (week?.to > store.to ? week.to : store.to);

/** A recall's texts, wherever they are kept, with the site's own reading of a later one. */
export async function textOf(number) {
  const store = recalls();
  if (!store.ready(number)) {
    const [text, [row]] = await Promise.all([siteText(number), rows("SELECT number, code_hash, body FROM readings WHERE number = ?", number)]);
    store.add(store.get(number), withReading(text ?? (await fetchAgain(number)), row));
  }
  return store.text(number);
}

function withReading(text, row) {
  const kept = row && siteReading(row);
  return kept?.reading && !text.reading && kept.hash === codeHash(text.code) ? { ...text, reading: kept.reading } : text;
}

// WHY: Forge SQL caps each response at 4 MiB. JSON escaping can double the bytes of a stored part.
const AT_ONCE = 600_000;

async function siteTexts(numbers) {
  const parts = new Map(numbers.map((number) => [number, []]));
  const sizes = await rows(`SELECT number, part, OCTET_LENGTH(body) AS size FROM added_text WHERE number IN (${numbers.map(() => "?").join(", ")}) ORDER BY number, part`, ...numbers);
  for (let i = 0; i < sizes.length;) {
    const batch = [];
    let bytes = 0;
    do {
      const { number, part, size } = sizes[i++];
      batch.push([number, part]);
      bytes += Number(size);
    } while (i < sizes.length && bytes + Number(sizes[i].size) <= AT_ONCE);
    const keys = batch.map(() => "(?, ?)").join(", ");
    for (const { number, part, body } of await rows(`SELECT number, part, body FROM added_text WHERE (number, part) IN (${keys})`, ...batch.flat())) {
      parts.get(number)[part] = body;
    }
  }
  return new Map([...parts].map(([number, bodies]) => [number, whole(bodies)]));
}

export async function allTexts() {
  const store = recalls(), later = store.recalls.filter((r) => !store.ready(r.number)).map((r) => r.number);
  if (!later.length) return store;
  const readings = new Map((await rows("SELECT number, code_hash, body FROM readings")).map((row) => [row.number, row]));
  for (let i = 0; i < later.length; i += 250) {
    for (const [number, text] of await siteTexts(later.slice(i, i + 250))) {
      store.add(store.get(number), withReading(text ?? (await fetchAgain(number)), readings.get(number)));
    }
  }
  return store;
}

/** A recall's line as a screen needs it: no long texts. */
export function brief(r) {
  const text = r.product.replace(/\s+/g, " ").trim();
  const product = text.length <= 220 ? text : text.slice(0, Math.max(0, text.lastIndexOf(" ", 219))) + "…";
  return { number: r.number, event: r.event, class: r.class, posted: r.posted, firm: r.firm, product, id: r.id, fda: fdaPage(r) };
}

const UMLAUTS = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };
const unaccented = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// WHY: the FDA files Dräger as "Draeger", while a plain accent strip gives "Drager". Either spelling finds the recall.
const spellings = (text) => (/^[\x00-\x7f]*$/.test(text) ? [text.toLowerCase()] : [unaccented(text), unaccented(text.normalize("NFC").toLowerCase().replace(/[äöüß]/g, (c) => UMLAUTS[c]))]);

export function mentions(r, words, names = []) {
  if (!names.every((name) => has(r.product, name))) return false;
  const written = spellings(`${r.number} ${r.firm} ${r.product}`).join("\n");
  return words.every((word) => spellings(word).some((spelled) => written.includes(spelled)));
}

/** Recalls whose number, firm or product holds every word asked for, newest first. */
export function search(parts, names, most = 25) {
  const out = parts.length ? recalls().recalls.filter((r) => mentions(r, parts, names)) : [];
  out.sort((a, b) => (a.posted < b.posted ? 1 : a.posted > b.posted ? -1 : 0));
  return { total: out.length, recalls: out.slice(0, most).map(brief) };
}
