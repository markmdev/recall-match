import { why } from "../../src/check/words.js";
import { device } from "./device.js";

const flat = (text) => text.replace(/\s+/g, " ").trim();

function grouped(list, keyOf) {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (groups.has(key)) groups.get(key).push(item); else groups.set(key, [item]);
  }
  return [...groups.values()];
}

export const alike = (units) => grouped(units, (u) => JSON.stringify([u.answer, why(u.answer, u.quote, u.unit.serial), u.quote]));

export const notices = (recalls) => grouped(recalls, (r) => JSON.stringify([r.event, flat(r.action ?? "")])).map((lines) => ({
  event: lines[0].event,
  action: lines[0].action ?? "",
  devices: grouped(lines, (r) => device(r.product)).map((same) => ({ name: device(same[0].product), numbers: same.map((r) => r.number) })),
}));

// WHY: openFDA also breaks lines inside a sentence, where the next begins in lower case.
export const paragraphs = (text) => text.trim().replace(/\s*\n\s*(?=[a-z])/g, " ").replace(/\s*\n\s*/g, "\n\n").replace(/[ \t]+/g, " ");

// WHY: openFDA keeps no more than 2,000 characters of a text.
const FDA_MOST = 1990;

export const stopsShort = (text) => text.length >= FDA_MOST && !/[.!?"”')\]]\s*$/.test(text);
