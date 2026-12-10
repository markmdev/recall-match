// A site that isn't there: Assets and Jira as the app's own three files see them, kept in memory, and slow enough
// that the page's waiting shows. It has the sample's list once that is made, and a small list of a hospital's own.
import { readFileSync } from "node:fs";

const pause = (ms) => new Promise((done) => setTimeout(done, process.env.NODE_TEST_CONTEXT ? 0 : ms));
const OWN = { id: "own", name: "Clinical engineering", units: 60 };
const OWN_FIELDS = [["serial", "Serial No."], ["model", "Model name"], ["maker", "Manufacturer"], ["where", "Ward"], ["owner", "Department"], ["tag", "Asset number"]];
export const site = { sample: [], issues: new Map(), refuse: new Set(), browse: true, requests: new Map(), next: 1, removed: [], stuck: new Set(), noReopen: new Set(), down: new Set(), admin: true, gone: new Set(), added: [], locked: new Set() };
export const ownUnits = () => JSON.parse(readFileSync("./sample/hospital.json", "utf8")).units.slice(0, OWN.units).map((u, n) => ({ ...u, id: "own" + n, key: "CE-" + (n + 1) }));
const own = () => [...ownUnits().filter((u) => !site.gone.has(u.id)), ...site.added];

export const asApp = () => "app", asUser = () => "user";
export const rest = async (client, method, path) => (path.endsWith("/myself") ? { displayName: "Dana Whitfield" } : path.includes("/mypermissions") ? { permissions: { ADMINISTER: { havePermission: site.admin }, BROWSE_PROJECTS: { havePermission: site.browse } } } : null);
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
// site.refuse: units whose request Jira refuses to open. site.stuck: tasks whose workflow has no move to done.
export const openTasks = async (client, project, tasks) => tasks.map((t) => {
  if (site.refuse.has(t.unit.id)) return { refused: "POST /rest/servicedeskapi/request answered 400: Field 'customfield_10050' is required." };
  const key = project.key + "-" + site.next++; site.issues.set(key, { ...t, done: false, notes: [] }); return { id: key, key };
});
export const closeTask = async (client, key, paragraph) => {
  if (site.down.has(key)) throw new Error("Jira didn't answer");
  const issue = site.issues.get(key);
  if (issue.done) { issue.notes.unshift(paragraph); return { status: "Closed", moved: false, noted: true }; }
  if (site.stuck.has(key)) return { stuck: "Waiting for support" };
  issue.notes.unshift(paragraph);
  issue.done = true;
  return { status: "Closed", moved: true, noted: true };
};
// Each request's comments, as Jira keeps them; site.posted counts the comments ever added.
site.posted = 0;
export const comment = async (client, key, body) => {
  const issue = site.issues.get(key);
  if (site.down.has(key)) throw new Error("Jira didn't answer");
  if (issue.done) return { done: "Closed" };
  const same = (issue.comments ??= []).find((c) => JSON.stringify(c.body) === JSON.stringify(body));     // added by a try cut off after
  if (same) return { comment: same.id };
  const id = String(++site.posted);
  issue.comments.push({ id, body: structuredClone(body) });
  return { comment: id };
};
export const noteTask = async (client, key, paragraph) => { site.issues.get(key).notes.unshift(paragraph); };
// site.noReopen: done tasks whose workflow offers no move back out of done.
export const reopenTask = async (client, key) => {
  const issue = site.issues.get(key);
  if (!issue.done) return { status: "Waiting for support", moved: false };
  if (site.noReopen.has(key)) return { stuck: "Closed" };
  issue.done = false;
  return { status: "Waiting for support", moved: true };
};
export const states = async (client, keys) => Object.fromEntries(keys.filter((key) => site.issues.has(key)).map((key) => [key, { done: site.issues.get(key).done, status: site.issues.get(key).done ? "Closed" : "Waiting for support" }]));
