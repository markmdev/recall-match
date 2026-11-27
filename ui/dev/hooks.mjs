// Swaps Forge's packages and the three files that talk to Jira and Assets for the stand-ins in dev/forge/, for
// everything imported after this.
import { registerHooks } from "node:module";

const standIn = (name) => new URL(`./forge/${name}.js`, import.meta.url).href;
const PACKAGES = { "@forge/api": "api", "@forge/kvs": "kvs", "@forge/llm": "llm", "@forge/sql": "sql", "@forge/events": "events", "@forge/resolver": "resolver", "@forge/teamwork-graph": "graph" };
registerHooks({
  resolve(specifier, context, next) {
    if (PACKAGES[specifier]) return { url: standIn(PACKAGES[specifier]), shortCircuit: true };
    if (specifier === "cloudflare:workers") return { url: standIn("cloudflare"), shortCircuit: true };
    if (/^\.\/(app\/)?(http|assets|jira)\.js$/.test(specifier) && context.parentURL?.includes("/src/")) return { url: standIn("site"), shortCircuit: true };
    return next(specifier, context);
  },
});
