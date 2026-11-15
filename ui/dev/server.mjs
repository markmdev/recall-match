// The page's calls, answered outside Forge, for `npm run dev`: the app's own code, with Forge's packages and the
// three files that talk to Jira and Assets swapped for the stand-ins in dev/forge/.
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const standIn = (name) => new URL(`./forge/${name}.js`, import.meta.url).href;
const PACKAGES = { "@forge/api": "api", "@forge/kvs": "kvs", "@forge/sql": "sql", "@forge/events": "events", "@forge/resolver": "resolver", "@forge/teamwork-graph": "graph" };
registerHooks({
  resolve(specifier, context, next) {
    if (PACKAGES[specifier]) return { url: standIn(PACKAGES[specifier]), shortCircuit: true };
    if (/^\.\/(app\/)?(http|assets|jira)\.js$/.test(specifier) && context.parentURL?.includes("/src/")) return { url: standIn("site"), shortCircuit: true };
    return next(specifier, context);
  },
});

const root = fileURLToPath(new URL("../..", import.meta.url));
process.chdir(root);
const { handler } = await import(pathToFileURL(root + "src/index.js").href);

createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  const { name, payload } = JSON.parse(body || "{}");
  try {
    const answer = await handler[name]({ payload: payload ?? {}, context: { accountId: "dev" } });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(answer ?? null));
  } catch (error) {
    console.error(name, error);
    response.writeHead(500, { "content-type": "text/plain" });
    response.end(String(error.message ?? error));
  }
}).listen(5198, "127.0.0.1");
