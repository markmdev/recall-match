// Recall Match on Forge: what the page asks for (the resolver), the long work (the queue's consumer), the weekly
// check and the Teamwork Graph connection.
import Resolver from "@forge/resolver";
import { EXAMPLES, catchOut, recallForForm } from "./app/catch.js";
import { recalls, search } from "./app/recalls.js";

const resolver = new Resolver();

resolver.define("home", async () => {
  const store = recalls();
  return { from: store.from, to: store.to, lines: store.recalls.length, events: new Set(store.recalls.map((r) => r.event)).size };
});

resolver.define("recalls.search", ({ payload }) => search(String(payload?.words ?? "")));
resolver.define("recalls.form", ({ payload }) => recallForForm(String(payload?.number ?? "")));
resolver.define("catch.examples", () => EXAMPLES.map((e) => ({ ...e, recall: recallForForm(e.recall) })));
resolver.define("catch.ask", ({ payload }) => catchOut(payload ?? {}));

export const handler = resolver.getDefinitions();
