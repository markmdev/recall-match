// One way to call Jira's and Assets' REST APIs: JSON in, JSON out, and a plain error that names the call.
import api, { assumeTrustedRoute } from "@forge/api";

export const asApp = () => api.asApp();
export const asUser = () => api.asUser();

/** client: asApp() or asUser(). Returns the parsed body, or null for an empty one. Throws on a status of 400 or more. */
export async function rest(client, method, path, body, headers = {}) {
  const response = await client.requestJira(assumeTrustedRoute(path), {
    method,
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (response.status >= 400) {
    const error = new Error(`${method} ${path.split("?")[0]} answered ${response.status}: ${text.slice(0, 400)}`);
    error.status = response.status;
    throw error;
  }
  return text ? JSON.parse(text) : null;
}

/** Runs make(item) for every item, at most `most` at a time, and returns the results in order. */
export async function each(items, most, make) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(most, items.length) }, async () => {
    while (next < items.length) { const n = next++; out[n] = await make(items[n], n); }
  }));
  return out;
}
