// The service desk side: the project the tasks live in, the tasks, and closing one with what was done.
import { each, rest } from "./http.js";
import { PRIORITY, priorityOf } from "./tasks.js";

/**
 * Makes a service project for the tasks. Only a Jira admin can, so `client` is the person who pressed the button.
 * Jira may take longer to make one than a call may last, and project names are unique, so a project of this name
 * that is already there is the one an earlier press made. Returns { id, key, name }.
 */
export async function makeProject(client, name, leadAccountId) {
  const found = await rest(client, "GET", `/rest/api/3/project/search?query=${encodeURIComponent(name)}`);
  const made = found.values?.find((p) => p.name === name) ?? await rest(client, "POST", "/rest/api/3/project", {
    key: "RM" + Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(""), name, leadAccountId, projectTypeKey: "service_desk",
    projectTemplateKey: "com.atlassian.servicedesk:simplified-it-service-management", assigneeType: "UNASSIGNED",
    description: "Tasks opened by Recall Match, one for each unit a recall names.",
  });
  // The person is the project's agent too, as in a project made by hand: Jira's own rules take anyone else who
  // comments or closes for a customer.
  const team = (await rest(client, "GET", `/rest/api/3/project/${made.key}/role`))["Service Desk Team"];
  if (team) {
    const role = team.slice(team.indexOf("/rest/")), { actors } = await rest(client, "GET", role);
    if (!actors.some((a) => a.actorUser?.accountId === leadAccountId)) await rest(client, "POST", role, { user: [leadAccountId] });
  }
  return { id: String(made.id), key: made.key, name };
}

/** Deletes the sample's project for good: left in Jira's trash, it would keep its name. */
export const removeProject = (client, project) => rest(client, "DELETE", `/rest/api/3/project/${project.key}?enableUndo=false`);

/** The site's service projects, for a hospital that picks its own: [{ id, key, name }]. */
export async function serviceProjects(client) {
  const out = [];
  for (let start = 0; ; start += 50) {
    const page = await rest(client, "GET", `/rest/api/3/project/search?typeKey=service_desk&orderBy=name&startAt=${start}&maxResults=50`);
    out.push(...page.values.map((p) => ({ id: String(p.id), key: p.key, name: p.name })));
    if (page.isLast !== false) return out;
  }
}

/** Whether tasks can be opened in a project: it has the work type "Task". */
export async function canOpenTasks(client, project) {
  const types = await rest(client, "GET", `/rest/api/3/issue/createmeta/${project.key}/issuetypes`).catch((error) => {
    if (error.status === 404 || error.status === 403) return null;
    throw error;
  });
  if (!types) return "not allowed";
  return (types.issueTypes ?? types.values ?? []).some((t) => t.name === "Task") ? "yes" : "no task type";
}

const REQUEST_TYPE = "Device recall";

export async function deskOf(client, project) {
  const { id: serviceDeskId } = await rest(client, "GET", `/rest/servicedeskapi/servicedesk/projectId:${project.id}`);
  const types = await rest(client, "GET", `/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype?searchQuery=${encodeURIComponent(REQUEST_TYPE)}`);
  let type = types.values.find((t) => t.name === REQUEST_TYPE);
  if (!type) {
    const task = (await rest(client, "GET", `/rest/api/3/issuetype/project?projectId=${project.id}`)).find((t) => t.name === "Task");
    type = await rest(client, "POST", `/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype`, {
      issueTypeId: task.id, name: REQUEST_TYPE, description: "A unit on your equipment list that an FDA recall names, opened by Recall Match.", helpText: "Recall Match opens these. Close each with what was done with the unit.",
    }, { "X-ExperimentalApi": "opt-in" });
  }
  const { requestTypeFields } = await rest(client, "GET", `/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype/${type.id}/field`);
  const required = requestTypeFields.filter((f) => f.required && f.fieldId !== "summary");
  const { values } = await rest(client, "GET", `/rest/api/3/priority/search?projectId=${project.id}&maxResults=100`);
  const named = new Map(values.map((p) => [p.name, p.id]));
  return {
    serviceDeskId: String(serviceDeskId), requestTypeId: String(type.id), priorities: Object.fromEntries(Object.entries(PRIORITY).filter(([, name]) => named.has(name)).map(([c, name]) => [c, named.get(name)])),
    needs: required.filter((f) => FILLED.includes(f.fieldId)).map((f) => f.fieldId), lacks: required.filter((f) => !FILLED.includes(f.fieldId)).map((f) => f.name),
  };
}

const FILLED = ["description", "duedate", "labels", "priority", "components"];

/**
 * Opens a request of type "Device recall" for each task, with the fields its project requires, then gives it its
 * description, due date, labels, priority and its unit's department where the project has a component of that name,
 * which a new request type doesn't take on the way in, and a link to its unit in Assets. tasks: [{ summary, description (ADF), due, labels, recallClass,
 * owner, unit: { id, title } }]. Returns [{ id, key } or { refused }], in their order: refused is what Jira said when
 * it wouldn't open the request.
 */
export async function openTasks(client, project, tasks) {
  const { baseUrl } = await rest(client, "GET", "/rest/api/3/serverInfo");
  const departments = new Set((await rest(client, "GET", `/rest/api/3/project/${project.key}/components`)).map((c) => c.name));
  return each(tasks, 4, async (t) => {
    const fields = { description: t.description, duedate: t.due, labels: t.labels, ...priorityOf(project, t.recallClass), ...(departments.has(t.owner) ? { components: [{ name: t.owner }] } : {}) };
    const needed = Object.fromEntries((project.desk.needs ?? []).filter((name) => name in fields).map((name) => [name, fields[name]]));
    let made;
    try {
      made = await rest(client, "POST", "/rest/servicedeskapi/request", { serviceDeskId: project.desk.serviceDeskId, requestTypeId: project.desk.requestTypeId, requestFieldValues: { summary: t.summary.slice(0, 250), ...needed }, ...("description" in needed ? { isAdfRequest: true } : {}) });
    } catch (error) {
      console.error("request not opened", String(error.message ?? error).slice(0, 600));
      return { refused: String(error.message ?? error).slice(0, 300) };
    }
    await setFields(client, made.issueKey, fields).catch((error) => console.error("request", made.issueKey, "opened without its details", String(error.message ?? error).slice(0, 600)));
    await rest(client, "POST", `/rest/api/3/issue/${made.issueKey}/remotelink`, { globalId: `recall-match-unit-${t.unit.id}`, object: { url: `${baseUrl}/jira/assets/object/${t.unit.id}`, title: t.unit.title, summary: "The unit in Assets" } })
      .catch((error) => console.error("request", made.issueKey, "opened without its unit's link", String(error.message ?? error).slice(0, 600)));
    return { id: String(made.issueId), key: made.issueKey };
  });
}

export async function setFields(client, issueKey, fields) {
  try {
    await rest(client, "PUT", `/rest/api/3/issue/${issueKey}`, { fields });
    return [];
  } catch (error) {
    const refused = error.status === 400 ? Object.keys(JSON.parse(error.body || "{}").errors ?? {}).filter((name) => name in fields) : [];
    if (!refused.length) throw error;
    console.error("request", issueKey, "set without", refused.join(", "), "which its project's screens don't take");
    const left = Object.fromEntries(Object.entries(fields).filter(([name]) => !refused.includes(name)));
    if (Object.keys(left).length) await rest(client, "PUT", `/rest/api/3/issue/${issueKey}`, { fields: left });
    return refused;
  }
}

export async function addDepartments(client, project, names) {
  const have = new Set((await rest(client, "GET", `/rest/api/3/project/${project.key}/components`)).map((c) => c.name));
  await each(names.filter((name) => !have.has(name)), 4, (name) => rest(client, "POST", "/rest/api/3/component", { name, project: project.key, description: "The department that owns the unit, from the equipment list." }));
}

const lead = (paragraph) => paragraph?.type === "paragraph" && paragraph.content?.[0]?.text;

/** Puts a paragraph at the head of a task's description: in place of one that begins the same way, so a retry doesn't add it twice. */
async function head(client, issueKey, description, paragraph) {
  const doc = description ?? { type: "doc", version: 1, content: [] };
  const after = lead(doc.content[0]) === lead(paragraph) ? doc.content.slice(1) : doc.content;
  await rest(client, "PUT", `/rest/api/3/issue/${issueKey}`, { fields: { description: { ...doc, content: [paragraph, ...after] } } });
}

/**
 * Closes a task as the person who did the work: what was done goes at the head of its description, then the move
 * to a done status, with Jira's resolution where the move asks for one. It is not a comment, because a service
 * project's own rules act on comments: one that Jira makes with the project reopens a closed request when someone
 * who is not one of its agents comments, and it reopened tasks this app had just closed.
 * done: the paragraph to add, in Jira's document format.
 * Returns { status, moved } once the task is done in Jira: the done status it is in, and whether this call moved it
 * there (a task someone already closed in Jira isn't moved again). Returns { stuck } with the task's status when its
 * workflow has no move to a done status from there; then nothing is changed.
 */
export async function closeTask(client, issueKey, done) {
  const { fields } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=description,status`);
  if (fields.status?.statusCategory?.key === "done") {
    // A done status may not take edits; Jira's own state is what counts, and the app keeps what was done.
    const noted = await head(client, issueKey, fields.description, done).then(() => true, (error) => { console.error("request", issueKey, "is done in Jira and took no note", String(error.message ?? error).slice(0, 300)); return false; });
    return { status: fields.status.name, moved: false, noted };
  }
  const { transitions } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}/transitions?expand=transitions.fields`);
  const move = transitions.find((t) => t.to?.statusCategory?.key === "done");
  if (!move) return { stuck: fields.status?.name ?? "its status" };
  await head(client, issueKey, fields.description, done);
  const resolutions = move.fields?.resolution?.allowedValues ?? [];
  const resolution = resolutions.find((r) => r.name === "Done") ?? resolutions[0];
  await rest(client, "POST", `/rest/api/3/issue/${issueKey}/transitions`, { transition: { id: move.id }, ...(resolution ? { fields: { resolution: { id: resolution.id } } } : {}) });
  return { status: move.to.name ?? move.name, moved: true, noted: true };
}

/**
 * Makes sure a task is open in Jira, for someone still looking for its unit: a task Jira holds as done is moved back
 * out of done, by a move its workflow offers from there. Returns { status, moved } with the status it is in, and
 * whether this call moved it; { stuck } with its done status when the workflow has no move out of done for this
 * person, and then nothing is changed.
 */
export async function reopenTask(client, issueKey) {
  const { fields } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=status`);
  if (fields.status?.statusCategory?.key !== "done") return { status: fields.status?.name ?? null, moved: false };
  const { transitions } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}/transitions`);
  const back = transitions.find((t) => t.to?.statusCategory?.key === "indeterminate") ?? transitions.find((t) => t.to?.statusCategory?.key === "new");
  if (!back) return { stuck: fields.status.name };
  await rest(client, "POST", `/rest/api/3/issue/${issueKey}/transitions`, { transition: { id: back.id } });
  return { status: back.to.name ?? back.name, moved: true };
}

/**
 * Tells an open request something in a comment, which changes nothing a person wrote on it. A request Jira holds as
 * done gets none, and one Jira moved to done while the comment went in has it taken out again. body: the comment, in
 * Jira's document format. since: when the app decided to add it; a comment with the same words added since (by a try
 * cut off before the app noted it) is that comment, so a retry never adds a second. Returns { done } with the done
 * status, or { comment } with the comment's id. An error after Jira took the comment says so: error.posted.
 */
export async function comment(client, issueKey, body, since) {
  const status = async () => (await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=status`)).fields.status;
  const before = await status();
  if (before?.statusCategory?.key === "done") return { done: before.name };
  const words = plain(body), from = new Date(since).getTime() - 60000;
  const { comments } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=100`);
  const added = comments.find((c) => new Date(c.created).getTime() >= from && c.body && plain(c.body) === words)
    ?? await rest(client, "POST", `/rest/api/3/issue/${issueKey}/comment`, { body });
  try {
    const after = await status();
    if (after?.statusCategory?.key === "done") {
      await rest(client, "DELETE", `/rest/api/3/issue/${issueKey}/comment/${added.id}`);
      return { done: after.name };
    }
  } catch (error) {
    throw Object.assign(error, { posted: true });
  }
  return { comment: String(added.id) };
}

/** Adds a paragraph at the head of an open task's description, and leaves the task where it is. */
export async function noteTask(client, issueKey, paragraph) {
  const { fields } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=description`);
  await head(client, issueKey, fields.description, paragraph);
}

/**
 * Where these tasks stand in Jira: { key: { done, status } }. A task deleted in Jira, or one the caller can't see, is
 * left out: Jira's bulk fetch names it apart instead of refusing the whole question, as a search would.
 */
export async function states(client, keys) {
  const out = {};
  await each(Array.from({ length: Math.ceil(keys.length / 100) }, (_, n) => keys.slice(n * 100, n * 100 + 100)), 2, async (part) => {
    const found = await rest(client, "POST", "/rest/api/3/issue/bulkfetch", { issueIdsOrKeys: part, fields: ["status"] });
    for (const issue of found.issues ?? []) out[issue.key] = { done: issue.fields.status.statusCategory.key === "done", status: issue.fields.status.name };
  });
  return out;
}

const INLINE = new Set(["paragraph", "heading"]);
const plain = (node) => (node.type === "text" ? node.text : node.type === "hardBreak" ? "\n" : (node.content ?? []).map(plain).join(INLINE.has(node.type) ? "" : "\n"));

export async function requestOf(client, issueKey) {
  const { fields } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=*all`);
  const objects = Object.values(fields).filter(Array.isArray).flat().filter((v) => v && typeof v === "object" && "objectId" in v).map((v) => String(v.objectId));
  return { words: [fields.summary, fields.description && plain(fields.description)].filter(Boolean).join("\n"), objects };
}
