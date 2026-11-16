// The service desk side: the project the tasks live in, the tasks, and closing one with what was done.
import { each, rest } from "./http.js";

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
export async function hasTask(client, project) {
  const types = await rest(client, "GET", `/rest/api/3/issue/createmeta/${project.key}/issuetypes`);
  return (types.issueTypes ?? types.values ?? []).some((t) => t.name === "Task");
}

/**
 * Opens tasks. tasks: [{ summary, description (ADF), due, labels }]. Returns [{ id, key } or null], in their order.
 * Jira makes the tasks of one call one after another, so they go 10 to a call, 4 calls at a time.
 */
export async function openTasks(client, project, tasks) {
  const parts = Array.from({ length: Math.ceil(tasks.length / 10) }, (_, n) => tasks.slice(n * 10, n * 10 + 10));
  const made = await each(parts, 4, async (part) => {
    const answer = await rest(client, "POST", "/rest/api/3/issue/bulk", {
      issueUpdates: part.map((t) => ({ fields: { project: { id: project.id }, issuetype: { name: "Task" }, summary: t.summary.slice(0, 250), description: t.description, duedate: t.due, labels: t.labels } })),
    });
    const failed = new Set((answer.errors ?? []).map((e) => e.failedElementNumber));
    if (answer.errors?.length) console.error("tasks not opened", JSON.stringify(answer.errors).slice(0, 600));
    let k = 0;
    return part.map((_, i) => (failed.has(i) ? null : { id: String(answer.issues[k].id), key: answer.issues[k++].key }));
  });
  return made.flat();
}

/**
 * Closes a task as the person who did the work: what was done goes at the head of its description, then the move
 * to a done status, with Jira's resolution where the move asks for one. It is not a comment, because a service
 * project's own rules act on comments: one that Jira makes with the project reopens a closed request when someone
 * who is not one of its agents comments, and it reopened tasks this app had just closed.
 * done: the paragraph to add, in Jira's document format. Returns false when the task's workflow has no such move.
 */
export async function closeTask(client, issueKey, done) {
  const { transitions } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}/transitions?expand=transitions.fields`);
  const move = transitions.find((t) => t.to?.statusCategory?.key === "done");
  if (!move) return false;
  const { fields } = await rest(client, "GET", `/rest/api/3/issue/${issueKey}?fields=description`);
  const description = fields.description ?? { type: "doc", version: 1, content: [] };
  await rest(client, "PUT", `/rest/api/3/issue/${issueKey}`, { fields: { description: { ...description, content: [done, ...description.content] } } });
  const resolutions = move.fields?.resolution?.allowedValues ?? [];
  const resolution = resolutions.find((r) => r.name === "Done") ?? resolutions[0];
  await rest(client, "POST", `/rest/api/3/issue/${issueKey}/transitions`, { transition: { id: move.id }, ...(resolution ? { fields: { resolution: { id: resolution.id } } } : {}) });
  return true;
}

/** Which of these tasks are done in Jira, for tasks closed there and not in the app: { key: { done, status } }. */
export async function states(client, keys) {
  const out = {};
  await each(Array.from({ length: Math.ceil(keys.length / 100) }, (_, n) => keys.slice(n * 100, n * 100 + 100)), 2, async (part) => {
    const found = await rest(client, "POST", "/rest/api/3/search/jql", { jql: `key in (${part.join(",")})`, fields: ["status"], maxResults: 100 });
    for (const issue of found.issues ?? []) out[issue.key] = { done: issue.fields.status.statusCategory.key === "done", status: issue.fields.status.name };
  });
  return out;
}
