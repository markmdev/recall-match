// The page's calls, answered outside Forge, for `npm run dev`: the app's own code, with Forge's packages and the
// three files that talk to Jira and Assets swapped for the stand-ins in dev/forge/.
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import "./hooks.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
process.chdir(root);
const { handler, portal } = await import(pathToFileURL(root + "src/index.js").href);

createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  const { name, payload } = JSON.parse(body || "{}");
  try {
    const answer = name === "ward" ? await portal.ward({ payload: {}, context: { accountId: "dev", extension: { request: { key: payload.request } } } }) : await handler[name]({ payload: payload ?? {}, context: { accountId: "dev" } });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(answer ?? null));
  } catch (error) {
    console.error(name, error);
    response.writeHead(500, { "content-type": "text/plain" });
    response.end(String(error.message ?? error));
  }
}).listen(5198, "127.0.0.1");
