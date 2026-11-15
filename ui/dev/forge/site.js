// A site that isn't there: Assets and Jira as the app's own three files see them, kept in memory, and slow enough
// that the page's waiting shows.
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const site = { units: [], issues: new Map(), next: 1 };

export const asApp = () => "app", asUser = () => "user";
export const rest = async (client, method, path) => (path.endsWith("/myself") ? { displayName: "Dana Whitfield" } : null);
export async function each(items, most, make) { const out = []; for (const [n, item] of items.entries()) out.push(await make(item, n)); return out; }

export const FIELDS = { tag: "Asset tag", type: "Device type", maker: "Maker", model: "Model", serial: "Serial number", where: "Location", owner: "Owner" };
export const workspace = async () => "dev";
export const makeList = async () => { await pause(900); return { workspaceId: "dev", schemaId: "1", schemaKey: "RMDEV", typeId: "1", attributes: {} }; };
export const addUnits = async (client, list, units) => { await pause(1500); site.units = units.map((u, n) => ({ ...u, id: String(n + 1), key: "RMDEV-" + (n + 1) })); return units.length; };
export const readUnits = async () => { await pause(600); return site.units; };
export const removeList = async () => { site.units = []; };

export const makeProject = async (client, name) => { await pause(900); return { id: "1", key: "RMD", name }; };
export const removeProject = async () => { site.issues.clear(); site.next = 1; };
export const openTasks = async (client, project, tasks) => tasks.map((t) => { const key = project.key + "-" + site.next++; site.issues.set(key, { ...t, done: false }); return { id: key, key }; });
export const closeTask = async (client, key) => { site.issues.get(key).done = true; return true; };
export const states = async (client, keys) => Object.fromEntries(keys.map((key) => [key, { done: site.issues.get(key)?.done ?? false, status: "" }]));
