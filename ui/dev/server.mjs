// The page's calls, answered outside Forge, for `npm run dev`. What needs Jira or Assets comes from dev/fixtures/:
// one JSON file for each call's name, saved from the real app.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../..", import.meta.url)));
const { EXAMPLES, catchOut, recallForForm } = await import("../../src/app/catch.js");
const { recalls, search } = await import("../../src/app/recalls.js");

const own = {
  "home": () => ({ from: recalls().from, to: recalls().to, lines: recalls().recalls.length, events: new Set(recalls().recalls.map((r) => r.event)).size }),
  "recalls.search": (p) => search(String(p?.words ?? "")),
  "recalls.form": (p) => recallForForm(String(p?.number ?? "")),
  "catch.examples": () => EXAMPLES.map((e) => ({ ...e, recall: recallForForm(e.recall) })),
  "catch.ask": (p) => catchOut(p ?? {}),
};

createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  const { name, payload } = JSON.parse(body || "{}");
  const fixture = fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
  const answer = own[name] ? await own[name](payload) : existsSync(fixture) ? JSON.parse(readFileSync(fixture, "utf8")) : null;
  response.writeHead(answer === null ? 404 : 200, { "content-type": "application/json" });
  response.end(JSON.stringify(answer ?? { error: `no answer for ${name}` }));
}).listen(5198, "127.0.0.1");
