// WHY: the FDA's product text runs to paragraphs, and often opens with the FDA's own field labels ("Brand Name: …
// Product Name: … Model/Catalog Number: …"). A name is kept from its first sentence, up to the first field that isn't
// a name; the recall's page has the rest. A sentence doesn't end at an initial or an item's number ("B. Braun", "1. …").
const NAME_LABEL = /\b(?:brand|product|generic) name:\s*/gi;
const SENTENCE_END = /(?<=[^\s.]{2})\.\s/;
const NEXT_FIELD = /[\s,;(]+(?:model|catalog|software|product description|component|udi|ref|part|item)\b[^:.]{0,24}:.*$/i;

// WHY: the FDA often gives the name twice, a brand and then the product ("MiniMed Flex MiniMed Flex Insulin Pump",
// "Resmed Astral 100/150 Resmed Astral 100/50 is a…"). It is said once: a phrase said twice in a row is kept once,
// and a name that starts over ends there, unless the sentence is still running ("Spectral CT and Spectral CT 7500").
function once(name) {
  const said = name.replace(/(?<![^ ])(\S+(?: \S+){0,5}) \1(?![^ ])/g, "$1"), words = said.split(" ");
  const again = words.findIndex((word, i) => i > 1 && word === words[0] && words[i + 1] === words[1] && !/^[a-z]+$/.test(words[i - 1]));
  return again < 0 ? said : words.slice(0, again).join(" ");
}

export const device = (product) => once(product.replace(NAME_LABEL, "").split(SENTENCE_END)[0].replace(NEXT_FIELD, "")).replace(/[\s.,;:-]+$/, "");
