// The recalls the app answers from: the copy of the last 12 months that ships with it (recalls/, made by
// data/build.js). The index is held whole; a recall's long lot and serial text is unpacked when it is asked for.
import { gunzipSync } from "node:zlib";

/** read(name) returns the bytes of one file of recalls/. */
export function openStore(read) {
  const { from, to, recalls } = JSON.parse(read("index.json").toString("utf8"));
  const byNumber = new Map(recalls.map((r) => [r.number, r]));
  const shards = new Map();
  const shard = (n) => {
    if (!shards.has(n)) {
      if (shards.size >= 3) shards.delete(shards.keys().next().value);      // a shard is 4 MB unpacked
      shards.set(n, JSON.parse(gunzipSync(read(`${String(n).padStart(3, "0")}.json.gz`)).toString("utf8")));
    }
    return shards.get(n);
  };
  const later = new Map();
  return {
    from, to, recalls,
    get: (number) => byNumber.get(number),
    /** { code, action, reading? }: the recall's lot and serial text, what it asks for, and a model's reading of a hard text. */
    text: (number) => later.get(number) ?? shard(byNumber.get(number).shard)[number],
    /** A recall posted after this copy was made: its line, and its texts once they are at hand. */
    add(line, text) {
      if (!byNumber.has(line.number)) { recalls.push(line); byNumber.set(line.number, line); }
      if (text) later.set(line.number, text);
    },
    /** Whether a recall's texts are at hand: always for the copy's own, and for a later one once add() got them. */
    ready: (number) => byNumber.get(number).shard !== undefined || later.has(number),
  };
}
