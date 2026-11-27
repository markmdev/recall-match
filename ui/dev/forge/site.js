// A site that isn't there: Assets and Jira as the app's own three files see them, kept in memory, and slow enough
// that the page's waiting shows. It has the sample's list once that is made, and a small list of a hospital's own.
import { readFileSync } from "node:fs";

const pause = (ms) => new Promise((done) => setTimeout(done, process.env.NODE_TEST_CONTEXT ? 0 : ms));
const OWN = { id: "own", name: "Clinical engineering", units: 60 };
const OWN_FIELDS = [["serial", "Serial No."], ["model", "Model name"], ["maker", "Manufacturer"], ["where", "Ward"], ["owner", "Department"], ["tag", "Asset number"]];
export const site = { sample: [], issues: new Map(), requests: new Map(), next: 1, removed: [], stuck: new Set(), down: new Set(), admin: true, gone: new Set(), added: [], locked: new Set() };
export const ownUnits = () => JSON.parse(readFileSync("./sample/hospital.json", "utf8")).units.slice(0, OWN.units).map((u, n) => ({ ...u, id: "own" + n, key: "CE-" + (n + 1) }));
const own = () => [...ownUnits().filter((u) => !site.gone.has(u.id)), ...site.added];

export const asApp = () => "app", asUser = () => "user";
export const rest = async (client, method, path) => (path.endsWith("/myself") ? { displayName: "Dana Whitfield" } : path.includes("/mypermissions") ? { permissions: { ADMINISTER: { havePermission: site.admin } } } : null);
export async function each(items, most, make) { const out = []; for (const [n, item] of items.entries()) out.push(await make(item, n)); return out; }

export const FIELDS = { tag: "Asset tag", type: "Device type", maker: "Maker", model: "Model", serial: "Serial number", where: "Location", owner: "Owner" };
export const workspace = async () => "dev";
export const makeList = async () => { await pause(900); return { workspaceId: "dev", schemaId: "sample", schemaKey: "RMDEV", typeId: "1", typeName: "Device", attributes: {} }; };
export const addUnits = async (client, list, units) => { await pause(1500); site.sample = units.map((u, n) => ({ ...u, id: String(n + 1), key: "RMDEV-" + (n + 1) })); return units.length; };
export const readUnits = async (client, list) => { await pause(600); return list.schemaId === "own" ? own() : site.sample; };
export const removeList = async (client, list) => { site.removed.push("list " + list.schemaId); site.sample = []; };
export const lists = async () => [OWN];
export const typesOf = async () => [{ id: "equipment", name: "Equipment", key: "Equipment", depth: 0 }, { id: "pump", name: "Infusion pump", key: "Infusion pump", depth: 1 }];
export const fieldsOf = async () => [{ id: "name", name: "Name" }, ...OWN_FIELDS.map(([id, name]) => ({ id, name }))];

export const makeProject = async (client, name) => { await pause(900); return { id: "1", key: "RMD", name }; };
export const removeProject = async (client, project) => { site.removed.push("project " + project.key); for (const key of [...site.issues.keys()]) if (key.startsWith(project.key + "-")) site.issues.delete(key); };
export const serviceProjects = async () => [{ id: "7", key: "CE", name: "Clinical Engineering desk" }, { id: "8", key: "ITS", name: "IT Support" }];
export const canOpenTasks = async () => "yes";
export const addDepartments = async (client, project, names) => { site.departments = names; };
export const setFields = async () => [];
export const requestOf = async (client, key) => site.requests.get(key) ?? { words: key, objects: [] };
export const deskOf = async (client, project) => {
  if (site.locked.has(project.key)) throw Object.assign(new Error("POST /rest/servicedeskapi/servicedesk/1/requesttype answered 403"), { status: 403 });
  return { serviceDeskId: "1", requestTypeId: "1", priorities: { I: "10000", II: "2", III: "3", none: "2" }, needs: [], lacks: [] };
};
export const openTasks = async (client, project, tasks) => tasks.map((t) => { const key = project.key + "-" + site.next++; site.issues.set(key, { ...t, done: false }); return { id: key, key }; });
export const closeTask = async (client, key) => { if (site.down.has(key)) throw new Error("Jira didn't answer"); if (site.stuck.has(key)) return false; site.issues.get(key).done = true; return true; };
export const states = async (client, keys) => Object.fromEntries(keys.map((key) => [key, { done: site.issues.get(key)?.done ?? false, status: "" }]));
