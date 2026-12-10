// Reads a recall's lot and serial text by code. Splits it into product blocks, and in each block finds the ids it
// names (lots, serials), ranges, or "all". It says so when it can't read a text (flags).

// The edge of a word, counting accented letters and digits as part of one.
const E = String.raw`(?![\p{L}\p{N}_])`, B = String.raw`(?<![\p{L}\p{N}_])`;
const START = String.raw`(?<![^\n])`;      // the start of a line: after a line feed and nothing else

const N = String.raw`(?:\s*(?:numbers?|nos?${E}\.?|codes?|ids?|#))?s?(?:\s*\(s\))?`;
const ID = String.raw`(?:(?:kit|affected|meter|device|xxxxx)\s+)?(?:lots?|batch(?:es)?|serials?|s/n|sns?|system\s+ids?|accession)(?:\s*/\s*(?:lots?|batch|serials?))?` + N;
const MW = String.raw`(?:model|catalog(?:ue)?|cat${E}\.?|ref(?:erence)?|upn|product\s+(?:code|id)|part|item|pack|material|sku|cfn|smn|sales\s+code|list|code)`;
const MODEL = String.raw`(?:(?:schiller|siemens|manufacturer)\s+)?` + MW + String.raw`(?:\s+name)?` + N + String.raw`(?:\s*/\s*` + MW + N + String.raw`)*(?:\s*\((?:smn|ref|upn)\))?`;
const UDI = String.raw`(?:(?:primary|unit\s+of\s+(?:dose|use)|itl)\s+)?(?:udi(?:\s*[-/]?\s*(?:di|pi)${E})?|unique\s+device\s+identifier|gtin(?:\s*/\s*di)?|ean|upc|di|unit\s+of\s+use|(?:each|case|dsp|carton|box)(?=\s*:))` + N;
const DATE = String.raw`(?:exp(?:iration|iry|ires)?${E}\.?(?:\s+dates?)?|shelf\s+life|(?:manufactur[\p{L}\p{N}_]+|mfg\.?)\s+dates?(?:\s+range)?|dates?\s+of\s+manufacture|use\s+by|updated|distributed)`;
const VERSION = String.raw`(?:(?:software|firmware|sw)\s+)?(?:versions?|service\s+packs?)`;
export const LABEL = new RegExp(
  String.raw`(?<![A-Za-z0-9])(?:(?<id>${ID})|(?<model>${MODEL})|(?<udi>${UDI})|(?<date>${DATE})|(?<version>${VERSION}))` +
  String.raw`(?<more>(?:\s*/\s*[A-Za-z][A-Za-z\- ]*)*)\s*(?:[:#]|(?=[\s(\d]))`, "giu");
const ITEM = new RegExp(String.raw`(?:${START}|(?<=[\n;]))[ \t]*\(?\d{1,3}[\).][ \t]+(?=\S)`, "gu");
const GS1 = String.raw`\(?01\)\s*(\d{12,14})((?:\s*\(\d{2,4}\)[^(\s,;]+)*)|(?<![A-Za-z0-9])01(\d{14})(21|10)([A-Z0-9]{3,20})(?![A-Za-z0-9])`;
const AI = /\((\d{2,4})\)([^(\s,;]+)/gu;
export const ALL = new RegExp(String.raw`${B}all${E}(?:\s+of)?(?:\s+the)?(?:\s+[A-Za-z.]+){0,3}?\s+(?:lots?|serials?|batch(?:es)?|units|devices|codes|s/n)${E}(?:\s*/\s*(?:lots?|serials?))?(?:\s+(?:numbers?|nos?${E}\.?|codes?))?([^.;\n]{0,70})`, "giu");
const ALL_AFTER_LABEL = new RegExp(String.raw`((?:lots?|serials?|batch)(?:\s*/\s*(?:lot|serial))?(?:\s*(?:numbers?|nos?${E}\.?|codes?|#))?s?\s*[:#]?\s*)all${E}(?!\s*⟦)([^.;\n]{0,70})`, "giu");
export const QUALIFIER = new RegExp(String.raw`${B}(up to|prior|before|after|below|above|between|from|manufactured|released|expir|beginning|starting|ending|through|thru|greater|less|since|within|with${E}|lower|higher|earlier|later|built|shipped|dated)`, "iu");
export const RANGE = /(?<![A-Za-z0-9])([A-Z0-9][A-Z0-9.\-/]*)\s+(to|through|thru|[-–—])\s+([A-Z0-9][A-Z0-9.\-/]*)(?![A-Za-z0-9])/giu;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)";
const DATETOKEN_SOURCE = String.raw`\d{1,2}/\d{1,2}/(?:\d{2}|(?:19|20)\d{2})|(?:19|20)\d{2}-[01]\d-[0-3]\d|\d{1,2}-?${MONTH}-?\d{2,4}|${MONTH}-\d{2,4}|[01]?\d-[0-3]?\d-(?:19|20)\d{2}|[0-3]?\d-[01]?\d-(?:19|20)\d{2}|(?:19|20)\d{2}-?${MONTH}-?\d{1,2}`;
const DATETOKEN = new RegExp(`(?<![A-Za-z0-9])(?:${DATETOKEN_SOURCE})(?![A-Za-z0-9])`, "giu"), WHOLE_DATETOKEN = new RegExp(`^(?:${DATETOKEN_SOURCE})$`, "iu");
const FILLER = new Set("each case cs ea box carton pouch unit units individual inner outer shelf pack kit and or the of for a an no n/a na none not applicable is are following products product only us ous u.s. o.u.s. hw sw dsp to be provided usa japan canada".split(" "));
export const NOTE = new RegExp(String.raw`see\s+attach|attachment|to be provided|not available|unknown|${B}tbd${E}|${B}pending${E}`, "iu");
export const CONDITION = new RegExp(String.raw`${B}(?:through|thru|prior to|and (?:above|below|earlier|later|lower|higher|prior)|beginning with|starting with|ending (?:in|with)|between|or (?:earlier|later|lower|higher)|(?:greater|less|lower|higher|more|fewer) than|or equal to|intervals?)${E}|[<>≤≥]`, "iu");

export const PART = /(?:serial|lot)\s+(?:numbers?|nos?\.?)\s+of\s+(?:the\s+)?(?:affected\s+)?(?:[a-z\-]+\s+){0,3}(?:components?|parts?|modules?|assembl(?:y|ies)|boards?|batter(?:y|ies)|blenders?|sensors?|cables?)(?![a-z])/iu;
const PLURAL = /(?:s|\(s\)|nos\.?)\s*[:#]?$/iu;
export const DASH = /(?<![A-Za-z0-9\-])([A-Z0-9]*\d[A-Z0-9]*)([-–])([A-Z0-9]*\d[A-Z0-9]*)(?![A-Za-z0-9\-])/giu;

const LISTED_LOT = /^\s*(?:in|of|from)\s+(?:the\s+)?(?:affected\s+)?(?:lots?|batch(?:es)?)(?![A-Za-z])[^:\n]{0,40}:/iu;
const squash = (s) => s.toLowerCase().replace(/\s+/gu, " ").trim();

export const isDate = (t) => WHOLE_DATETOKEN.test(t);
const digits = (s) => /^[0-9]+$/.test(s);
const strip = (s, chars) => {
  let a = 0, z = s.length;
  while (a < z && chars.includes(s[a])) a++;
  while (z > a && chars.includes(s[z - 1])) z--;
  return s.slice(a, z);
};

/** A product code with a right check digit. */
export function gtinOk(d) {
  if (!/^\d{12,14}$/.test(d)) return false;
  let sum = 0;
  [...d.slice(0, -1)].reverse().forEach((c, i) => { sum += Number(c) * (i % 2 === 0 ? 3 : 1); });
  return (10 - sum % 10) % 10 === Number(d.at(-1));
}

export function norm(s) {
  s = strip(s.toUpperCase().trim(), ".,;:()[]");
  return s.replace(/^0+/, "") || s;
}

/** An id without its punctuation: G-33126 and G33126 are one serial. */
export const bare = (s) => norm(s).replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");

export function tokens(text) {
  return text.split(new RegExp(String.raw`[\s,;]+|${B}and${E}|&`, "u")).map((t) => strip(t, ".,;:()[]*/")).filter(Boolean);
}

export const shape = (t) => t.replace(/\d+/gu, "9").replace(/[A-Za-z]+/g, "A");
export const each = (t) => t.replace(/\d/gu, "9").replace(/[A-Za-z]/g, "A");

/** "0003-1533" or "CN63220-CN70093": two ids of one shape, the first below the second, with a dash and no spaces between. */
export function dashRange(a, z) {
  if (each(a) !== each(z) || !computable(a, z)) return false;
  [a, z] = [norm(a), norm(z)];
  if (digits(a)) return BigInt(a) < BigInt(z);
  return BigInt(splitNumber(a)[2]) < BigInt(splitNumber(z)[2]);
}

/**
 * The product codes a multi-product notice writes on lines of their own as headings ("3045-0026", then its lots, then
 * "3045-0028", ...): codes the product description names, outside any lot or serial label of its own, standing alone
 * on a line of the text, two or more of them.
 */
function headings(text, desc) {
  const listedInDesc = new Set();
  for (const m of desc.matchAll(LABEL)) if (m.groups.id) for (const t of tokens(desc.slice(m.index + m[0].length).split(/[\n.;]/u)[0])) listedInDesc.add(norm(t));
  const named = new Set(tokens(desc).filter((t) => /\d/u.test(t) && t.length >= 4 && !gtinOk(t) && !isDate(t) && !listedInDesc.has(norm(t))).map(norm));
  if (named.size < 2) return new Set();
  const found = new Set();
  for (const line of text.split("\n")) {
    const t = tokens(line);
    if (t.length === 1 && named.has(norm(t[0]))) found.add(norm(t[0]));
  }
  return found.size >= 2 ? found : new Set();
}

/** Cuts the text into [kind, value, joined, at line start] pieces in order: item, head, id, model, udi, date, version. */
function segments(text, desc = "") {
  const marks = [...text.matchAll(ITEM)].map((m) => [m.index, m.index + m[0].length, "item", ""]);
  for (const m of text.matchAll(LABEL)) {
    const kind = ["id", "model", "udi", "date", "version"].find((k) => m.groups[k]);
    marks.push([m.index, m.index + m[0].length, kind, m.groups.more || "", m[0]]);
  }
  marks.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  const clean = [];
  for (const mark of marks) if (!clean.length || mark[0] >= clean.at(-1)[1]) clean.push(mark);
  const out = [];
  if (!clean.length || clean[0][0] > 0) out.push(["head", clean.length ? text.slice(0, clean[0][0]) : text, "", true]);
  clean.forEach(([s, e, kind, more, label], n) => {
    const next = n + 1 < clean.length ? clean[n + 1][0] : text.length;
    let at = s;
    while (at > 0 && (text[at - 1] === " " || text[at - 1] === "\t")) at--;
    // "No UDI" on a line of its own opens the next product as a UDI label does
    if (kind === "udi" && /(?:^|\n)[ \t]*no[ \t]+$/iu.test(text.slice(Math.max(0, at - 40), s))) at = text.lastIndexOf("\n", s - 1) + 1;
    out.push([kind, text.slice(e, next), more, at === 0 || text[at - 1] === "\n", label ?? ""]);
  });
  // a product heading on a line of its own inside a list starts the next product: its lots are not the list's
  const heads = headings(text, desc);
  if (heads.size) for (let n = 0; n < out.length; n++) {
    if (out[n][0] !== "id") continue;
    const lines = out[n][1].split("\n");
    const k = lines.findIndex((line, j) => j > 0 && tokens(line).length === 1 && heads.has(norm(tokens(line)[0])));
    if (k < 0) continue;
    const rest = lines.slice(k + 1).join("\n");
    out.splice(n + 1, 0, ["head", lines[k] + "\n", "", true, ""], ...(rest.trim() ? [["id", rest, out[n][2], true, out[n][4]]] : []));
    out[n][1] = lines.slice(0, k).join("\n") + "\n";
  }
  // the last line of a list or date, when a product's own label follows it, is that next product's name
  for (let n = 0; n < out.length - 1; n++) {
    const [kind, value] = out[n];
    if ((kind !== "id" && kind !== "date") || (out[n + 1][0] !== "udi" && out[n + 1][0] !== "model")) continue;
    const body = value.trimEnd();
    const cut = Math.max(body.lastIndexOf("\n"), body.lastIndexOf(";"));
    const tail = cut >= 0 ? body.slice(cut + 1) : "";
    const tailTokens = tokens(tail);
    if (cut < 0 || !tailTokens.length || !/[A-Za-z0-9]/.test(tail)) continue;
    const before = new Set(tokens(value.slice(0, cut).replace(new RegExp(GS1, "gu"), " ")).map(shape));
    if (kind === "date" || !tailTokens.every((t) => before.has(shape(t)))) {
      out[n][1] = value.slice(0, cut + 1);
      out.splice(n + 1, 0, ["head", tail, "", true]);
    }
  }
  return out;
}

const newBlock = () => ({ text: "", ids: new Set(), ranges: [], maybe: [], all: false, cond: [], note: false, hasScope: false, codes: false });

/**
 * A recall's lot and serial text as product blocks: { blocks, flags, desc }. A block has the product's own text, the
 * ids and ranges it lists, whether it covers every lot or serial, and the conditions it sets. flags says why code
 * can't be trusted with this text; when it is empty, code read it.
 */
export function parse(code, desc = "") {
  const flags = [], blocks = [];
  let b = newBlock();
  const knownUdis = new Set((code.slice(0, 200000).match(/\d{12,14}/gu) ?? []).filter(gtinOk));

  // "all lots", "all serial numbers": kept as a mark so the words inside aren't read as labels
  let text = code.replace(ALL, (m, rest) => (LISTED_LOT.test(rest ?? "") ? m : (QUALIFIER.test(rest ?? "") ? " ⟦ALLCOND⟧ " : " ⟦ALL⟧ ") + (rest ?? "")));
  const named = squash(desc);
  text = text.replace(ALL_AFTER_LABEL, (m, label, rest) => label + (QUALIFIER.test(rest) ? " ⟦ALLCOND⟧ " : " ⟦ALL⟧ ") + rest);

  const close = () => {
    if (b.text.trim()) blocks.push(b);
    b = newBlock();
  };
  const add = (id) => { b.ids.add(norm(id)); b.hasScope = true; };

  for (let [kind, value, more, atStart, label] of segments(text, desc)) {
    if (more.trim()) flags.push("a label joins several fields with slashes");
    if (kind === "item") { close(); kind = "head"; }
    else if (b.hasScope && /[A-Za-z0-9]/.test(value.replaceAll("⟦ALL⟧", ""))) {
      // after ids, a model or free text starts the next product; so does any label that opens a new line
      if (kind === "model" || (kind === "udi" && atStart) || (kind === "head" && tokens(value).some((t) => /\d/u.test(t) && t.length > 2))) close();
    }
    b.text += " " + kind + ": " + value;
    if (value.includes("⟦ALLCOND⟧")) flags.push("'all' with a condition");
    if (value.includes("⟦ALL⟧")) b.all = b.hasScope = true;
    value = value.replaceAll("⟦ALLCOND⟧", " ").replaceAll("⟦ALL⟧", " ");
    for (const g of value.matchAll(new RegExp(GS1, "gu"))) {
      if (g[1] !== undefined) { for (const [, ai, v] of (g[2] ?? "").matchAll(AI)) if (ai === "21" || ai === "10") add(v); }
      else if (gtinOk(g[3])) add(g[5]);
    }
    let rest = value.replace(new RegExp(GS1, "gu"), " ");
    if (kind === "id") {
      if (NOTE.test(value)) b.note = true;
      for (const [, a, sep, z] of rest.replace(DATETOKEN, " ").matchAll(RANGE)) {
        if (!/\d/u.test(a) || !/\d/u.test(z)) continue;
        if (["to", "through", "thru"].includes(sep.toLowerCase())) { b.ranges.push([a.toUpperCase(), z.toUpperCase()]); b.hasScope = true; }
        else flags.push("a spaced dash between two ids");
      }
      let words = 0;
      const items = rest.split(/[,;\n]/).map((i) => i.trim()).filter(Boolean);
      const two = items.filter((i) => /^[A-Z0-9\-]{2,8} [A-Z0-9\-]{2,8}$/.test(i));
      if (items.length >= 4 && two.length >= 0.6 * items.length) {
        two.forEach(add);
        rest = items.filter((i) => !two.includes(i)).join(" ");
      }
      for (const line of rest.split("\n")) {
        const lineTokens = tokens(line);
        if (lineTokens.length >= 2 && /[A-Za-z]{3}/u.test(line) && named.includes(squash(line))) continue;
        if (lineTokens.length === 2 && gtinOk(lineTokens[1]) && !gtinOk(lineTokens[0])) {      // "code <tab> GTIN": a product line inside a list
          close(); b.text += " head: " + line; b.codes = true; continue;
        }
        for (const t of lineTokens) {
          const low = t.toLowerCase();
          if (FILLER.has(low) || ["through", "thru", "-", "–"].includes(low) || isDate(t)) continue;
          if (/x{3,}|\*/i.test(t)) { flags.push("a pattern with wildcards, not an id"); continue; }
          if (!/\d/u.test(t)) {
            if (/^(?:[A-Za-z][a-z]+|[a-z]+)$/.test(t)) words++;
            else if (t.length >= 3) add(t);
            continue;
          }
          if (knownUdis.has(t) && /(?:udi|gtin|(?<![\p{L}\p{N}_])di|each|case|ean)[^\p{L}\p{N}_]{0,6}$/iu.test(code.slice(Math.max(0, code.indexOf(t) - 30), code.indexOf(t)))) continue;
          const pair = /^([A-Z0-9]+)[-–]([A-Z0-9]+)$/iu.exec(t);
          if (pair && dashRange(pair[1], pair[2])) (PLURAL.test(label.trim()) ? b.ranges : b.maybe).push([pair[1].toUpperCase(), pair[2].toUpperCase()]);
          const joined = /^([A-Z0-9]{5,})\.([A-Z0-9]{5,})$/iu.exec(t);
          if (joined && items.length >= 3 && each(joined[1]) === each(joined[2])) { add(joined[1]); add(joined[2]); }
          add(t);
        }
      }
      if (words > 2) flags.push("words inside a list of ids");
      if (CONDITION.test(rest) && !b.ranges.length) flags.push("a condition in words");
    } else {
      if (kind === "date" || kind === "version") {
        b.cond.push((kind === "version" && /software|firmware|sw/iu.test(label) ? "software" : kind) + ": " + value.trim().slice(0, 120));
        const odd = tokens(rest.replace(DATETOKEN, " ")).filter((t) => /\d/u.test(t))
          .some((t) => t.length >= 6 && !isDate(t) && !/[a-z]{3,}/.test(t) && !(kind === "version" && t.includes(".")));
        if (odd) flags.push("codes after a date or version label");
      }
      if (NOTE.test(value)) b.note = true;
      if (kind === "head" && CONDITION.test(value)) flags.push("a condition in words");
      const withDigits = tokens(rest).filter((t) => /\d/u.test(t));
      if (kind === "udi" && withDigits.filter((t) => !/^\d{10,14}$/u.test(t) && !isDate(t) && !b.ids.has(norm(t))).length >= 3) flags.push("codes after a UDI label that aren't UDIs");
      if ((kind === "head" || kind === "model") && withDigits.length) b.codes = true;
    }
  }
  close();

  // "all lots of the following products: A; B; C" -> the products after it belong to it
  const merged = [];
  for (const x of blocks) {
    const last = merged.at(-1);
    if (last && !x.hasScope && last.all && !last.ids.size && (last.open ?? !last.codes)) {
      last.text += " " + x.text; last.open = true; last.cond.push(...x.cond); last.codes = true;
    } else if (last && last.hasScope && !x.hasScope && !x.codes && !x.cond.length && !x.note) {
      last.text += " " + x.text;      // a UDI on its own after the list belongs to that product
    } else merged.push(x);
  }
  const scoped = merged.filter((x) => x.hasScope);
  if (scoped.length && merged.some((x) => !x.hasScope && !x.note && /\d/u.test(x.text))) flags.push("some products have no lots or serials of their own");
  if (!scoped.length && (CONDITION.test(code) || new RegExp(`${B}range${E}`, "iu").test(code))) flags.push("no ids read and the text has a condition");
  if (!scoped.length && (code.match(/[A-Za-z0-9]*\d[A-Za-z0-9\-]*/gu) ?? []).length - knownUdis.size > 12) flags.push("many codes and no lot or serial label");
  if (merged.some((x) => [...x.ids].some((i) => i.length <= 2))) flags.push("ids of one or two characters");
  return { blocks: merged, flags: [...new Set(flags)].sort(), desc, part: PART.test(code.slice(0, 5000)) || PART.test(desc) };
}

const splitNumber = (s) => /^(.*?)(\d+)$/u.exec(s);

const tight = (s) => s.replace(/[^A-Z0-9]/g, "");

export function inRange(i, a, z) {
  [i, a, z] = [norm(i), norm(a), norm(z)];
  if (within(i, a, z)) return true;
  const [ti, ta, tz] = [tight(i), tight(a), tight(z)];
  return (ti !== i || ta !== a || tz !== z) && Boolean(ti && ta && tz) && within(ti, ta, tz);
}

function within(i, a, z) {
  if (i === a || i === z) return true;
  if (digits(i) && digits(a) && digits(z)) return BigInt(a) <= BigInt(i) && BigInt(i) <= BigInt(z);
  const pa = splitNumber(a), pz = splitNumber(z), pi = splitNumber(i);
  if (pa && pz && pi && pa[1] === pz[1] && pz[1] === pi[1] && pa[2].length === pz[2].length && pz[2].length === pi[2].length)
    return BigInt(pa[2]) <= BigInt(pi[2]) && BigInt(pi[2]) <= BigInt(pz[2]);
  return false;
}

/** A range whose two ends code can compare: both numbers, or one prefix and numbers of one length. */
export function computable(a, z) {
  [a, z] = [norm(a), norm(z)];
  return comparable(a, z) || comparable(tight(a), tight(z));
}

function comparable(a, z) {
  if (digits(a) && digits(z)) return true;
  const pa = splitNumber(a), pz = splitNumber(z);
  return Boolean(pa && pz && pa[1] === pz[1] && pa[2].length === pz[2].length);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** The model's name stands in the text as a word of its own. */
export const has = (text, model) => new RegExp(`(?<![A-Za-z0-9])${escape(model)}(?![A-Za-z0-9])`, "iu").test(text);

export const beside = (desc, model) => desc.split(/\n\s*\n|;|\s+and\s+(?=[A-Z])/u).filter((entry) => has(entry, model)).flatMap(tokens);

/** The product description limits the recall to a software version, so "all serial numbers" means all that run it. */
export const versioned = (desc) => VERSIONED.test(desc);
const VERSIONED = /(?:software|firmware)\s+versions?\s*:?\s*(?:v\.?\s*)?\d[\w.\-]*/i;
export const versionWords = (desc) => VERSIONED.exec(desc);

const kept = new WeakMap();
/**
 * A value worked out once for a recall's text, however many units are asked about it: a text can be millions of
 * characters, and a hospital can own dozens of units of its model. `about` is the object every unit's question
 * shares: the recall's { code, desc }, a parse of it, or one of its blocks.
 */
export function once(about, key, make) {
  let mine = kept.get(about);
  if (!mine) kept.set(about, mine = new Map());
  if (!mine.has(key)) mine.set(key, make());
  return mine.get(key);
}

/** The blocks of a parsed text that are about this model, or the answer when there are none to ask. */
function blocksOf(parsed, model) {
  const { blocks } = parsed;
  let mine = blocks.filter((x) => has(x.text, model));
  if (!mine.length) {
    if (!has(parsed.desc, model)) return { answer: "no" };
    const own = new Set(beside(parsed.desc, model).filter((t) => /\d/u.test(t) && t.length > 3).map(norm));
    const labelled = [...parsed.desc.matchAll(/([A-Za-z0-9][\w\-.]*\d[\w\-.]*)\s*\(([A-Za-z][A-Za-z0-9 ]{0,11})\)/gu)];
    if (labelled.some(([, , label]) => !has(model, label))) for (const [, number, label] of labelled) if (has(model, label)) own.add(norm(number));
    mine = blocks.filter((x) => tokens(x.text).some((t) => own.has(norm(t))));
    if (mine.length) return { mine };
    const named = blocks.filter((x) => x.codes && tokens(x.text).some((t) => /\d/u.test(t) && t.length > 3 && !digits(t) && has(parsed.desc, t)));
    mine = blocks.filter((x) => !named.includes(x));
    if (!mine.length) mine = blocks;
    if (!mine.length) return { answer: "check" };
  }
  return { mine };
}

/**
 * recall: { code }. A test of whether a place in its text can be a unit's own id: not a list's item number "(5)", and
 * not inside what a model or software version label gives ("Model Number: 722225", "Software Version: R3.1"), up to
 * the next label or blank line.
 */
export function idPlace(recall) {
  return once(recall, "id places", () => {
    const { code } = recall, marks = [];
    for (const m of code.matchAll(ITEM)) marks.push([m.index, m.index + m[0].length, "item"]);
    for (const m of code.matchAll(LABEL)) marks.push([m.index, m.index + m[0].length, ["id", "model", "udi", "date", "version"].find((k) => m.groups[k])]);
    marks.sort((a, b) => a[0] - b[0]);
    return (at) => {
      let lo = 0, hi = marks.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (marks[mid][0] <= at) lo = mid + 1; else hi = mid; }
      const last = marks[lo - 1];
      if (!last) return true;
      if (last[2] === "item") return at >= last[1];
      return !(last[2] === "model" || last[2] === "version") || code.slice(last[1], at).includes("\n\n");
    };
  });
}

/** yes: the recall names this unit. check: it names the model, but not by lot or serial. no: neither. */
export const blocksFor = (parsed, model) => once(parsed, "blocks of " + model, () => blocksOf(parsed, model));

const groups = (s) => norm(s).split(/[-.]/u);

/**
 * A range written in groups whose groups before the last differ ("131-2-00580 through 262-3-20277"): nothing says
 * the maker counts across them, so only its two written ends are known to be on the list.
 */
export function grouped(a, z) {
  const ga = groups(a), gz = groups(z);
  return ga.length >= 2 && ga.length === gz.length && ga.slice(0, -1).join("-") !== gz.slice(0, -1).join("-");
}

export const isEnd = (i, a, z) => inRange(i, a, a) || inRange(i, z, z);

/** The conditions of a product's block that a unit's lot or serial can't settle: the software it runs. */
export const unsettled = (x) => x.cond.filter((c) => c.startsWith("software:"));

/** yes: the block lists the unit with nothing else to settle. if: it lists the unit under a condition or in a range code can't order. */
function listedBy(x, i) {
  const hit = x.ids.has(i) || (bare(i).length >= 4 && once(x, "bare ids", () => new Set([...x.ids].map(bare))).has(bare(i)));
  const inside = x.ranges.filter(([a, z]) => inRange(i, a, z));
  if (!hit && !inside.length) return null;
  if (!hit && inside.every(([a, z]) => grouped(a, z) && !isEnd(i, a, z))) return "if";
  return unsettled(x).length ? "if" : "yes";
}

/**
 * Why a unit the model's own list names is still a unit to look at: { how: "condition" } when the list sets a
 * condition (a software version), { how: "groups", range } when only a range written in groups holds it. Else null.
 */
export function onListIf(parsed, model, ident) {
  const i = norm(ident);
  for (const x of blocksFor(parsed, model).mine ?? []) {
    if (listedBy(x, i) !== "if") continue;
    const range = x.ranges.find(([a, z]) => inRange(i, a, z) && grouped(a, z) && !isEnd(i, a, z));
    const named = x.ids.has(i) || (bare(i).length >= 4 && [...x.ids].some((y) => bare(y) === bare(i)));
    return named || !range ? { how: "condition" } : { how: "groups", range };
  }
  return null;
}

/** A GS1 barcode typed where a serial goes, "(01)00840094455993(11)260220(21)2225150": its serial (21) and lot (10). */
export function barcode(typed) {
  const s = String(typed ?? "").replace(/\s+/gu, "");
  if (!/^\(01\)\d{12,14}(?:\(\d{2,4}\)[^(]+)+$/u.test(s)) return null;
  const ai = Object.fromEntries([...s.matchAll(AI)].map(([, k, v]) => [k, v]));
  return ai["21"] || ai["10"] ? { serial: ai["21"] ?? null, lot: ai["10"] ?? null } : null;
}

/** The text lists no lot, serial or range for any product, and doesn't say "all": nothing names a unit. */
export const noUnits = (parsed) => parsed.blocks.every((x) => !x.ids.size && !x.ranges.length && !x.maybe.length && !x.all);

export function match(parsed, model, ident) {
  const { blocks } = parsed, { mine, answer } = blocksFor(parsed, model);
  if (answer) return answer;
  const i = norm(ident);
  let out = "no";
  for (const x of mine) {
    const listed = listedBy(x, i);
    if (listed === "yes") return "yes";
    if (listed === "if") { out = "check"; continue; }
    if (x.ranges.some(([a, z]) => !computable(a, z) || (grouped(a, z) && groups(i).length === groups(a).length && each(norm(i)) !== each(norm(a)))) || x.maybe.some(([a, z]) => inRange(i, a, z))) out = "check";
    if (x.all) {
      if (!x.cond.length && !versioned(parsed.desc)) return "yes";
      out = "check";
    } else if (!x.hasScope || x.cond.some((c) => c.startsWith("software:"))) out = "check";
  }
  if (out === "no" && blocks.some((x) => x.ids.has(i))) out = "check";      // listed, but under another product of this recall
  return out;
}
