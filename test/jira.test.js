import assert from "node:assert/strict";
import test from "node:test";

const { rest } = await import("../src/app/http.js");
const { canOpenTasks, deskOf, openTasks } = await import("../src/app/jira.js");

const answer = (status, body = "", headers = {}) => ({ status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: (name) => headers[name.toLowerCase()] ?? null } });
const jira = (respond) => {
  const calls = [];
  return { calls, requestJira: async (route, options) => { const call = { method: options.method, path: route.value, body: options.body && JSON.parse(options.body) }; calls.push(call); return respond(call, calls); } };
};

test("a call Jira turns away for its rate limit is made again after the wait Jira gives", async () => {
  const client = jira((call, calls) => (calls.length === 1 ? answer(429, "", { "retry-after": "0" }) : answer(200, { ok: true })));
  assert.deepEqual(await rest(client, "PUT", "/rest/api/3/issue/RM-1", { fields: {} }), { ok: true });
  assert.equal(client.calls.length, 2);
});

test("a call Jira keeps turning away for its rate limit fails in the end", async () => {
  const client = jira(() => answer(429, "", { "retry-after": "0" }));
  await assert.rejects(rest(client, "GET", "/rest/api/3/myself"), (error) => error.status === 429);
});

const project = { id: "10002", key: "RM", desk: { serviceDeskId: "4", requestTypeId: "51", priorities: { I: "1", II: "2", III: "3", none: "2" } } };
const task = (owner) => ({ summary: "Affected: infant warmer HDJL12345", description: { type: "doc", version: 1, content: [] }, due: "2026-12-04", labels: ["recall-match"], recallClass: "I", owner, unit: { id: "77", title: "NICU-04 · Infant warmer · NICU" } });
const site = (fields) => jira((call, calls) => {
  if (call.path === "/rest/api/3/serverInfo") return answer(200, { baseUrl: "https://example.atlassian.net" });
  if (call.path === "/rest/api/3/project/RM/components") return answer(200, [{ id: "1", name: "NICU" }]);
  if (call.path === "/rest/servicedeskapi/request") return answer(201, { issueId: "10001", issueKey: "RM-1" });
  if (call.method === "PUT") {
    const refused = Object.keys(call.body.fields).filter((f) => !fields.includes(f));
    return refused.length ? answer(400, { errorMessages: [], errors: Object.fromEntries(refused.map((f) => [f, `Field '${f}' cannot be set. It is not on the appropriate screen, or unknown.`])) }) : answer(204);
  }
  return answer(201, { id: 1 });
});
const puts = (client) => client.calls.filter((c) => c.method === "PUT").map((c) => c.body.fields);

test("a request whose project's screens leave out the due date still gets its description, labels, priority and department", async () => {
  const client = site(["description", "labels", "priority", "components"]);
  assert.deepEqual(await openTasks(client, project, [task("NICU")]), [{ id: "10001", key: "RM-1" }]);
  const last = puts(client).at(-1);
  assert.deepEqual(Object.keys(last).sort(), ["components", "description", "labels", "priority"]);
  assert.deepEqual(last.components, [{ name: "NICU" }]);
  assert.deepEqual(last.priority, { id: "1" });
});

test("a unit's owner that isn't one of the project's components goes on no request", async () => {
  const client = site(["description", "labels", "priority", "components", "duedate"]);
  await openTasks(client, project, [task("Facilities")]);
  assert.deepEqual(puts(client).map((f) => f.components), [undefined]);
});

test("a wait Jira asks for is waited out in full, however long", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = jira((call, calls) => (calls.length === 1 ? answer(429, "", { "retry-after": "60" }) : answer(200, { ok: true })));
  const done = rest(client, "GET", "/rest/api/3/myself");
  await new Promise(setImmediate);
  t.mock.timers.tick(59000);
  await new Promise(setImmediate);
  assert.equal(client.calls.length, 1);
  t.mock.timers.tick(1000);
  assert.deepEqual(await done, { ok: true });
  assert.equal(client.calls.length, 2);
});

test("a recall now classed I moves its request's due date even where the project's screens refuse its priority", async () => {
  const { setFields } = await import("../src/app/jira.js");
  const client = site(["description", "labels", "duedate", "components"]);
  assert.deepEqual(await setFields(client, "RM-1", { priority: { id: "1" }, duedate: "2026-12-04" }), ["priority"]);
  assert.deepEqual(client.calls.at(-1).body, { fields: { duedate: "2026-12-04" } });
});

test("a project whose tasks must have a description gets each request opened with it", async () => {
  const strict = { ...project, desk: { ...project.desk, needs: ["description"] } };
  const client = jira((call) => {
    if (call.path === "/rest/api/3/serverInfo") return answer(200, { baseUrl: "https://example.atlassian.net" });
    if (call.path === "/rest/api/3/project/RM/components") return answer(200, []);
    if (call.path === "/rest/servicedeskapi/request") return call.body.requestFieldValues.description ? answer(201, { issueId: "10001", issueKey: "RM-1" }) : answer(400, { errorMessage: "Description is required." });
    return call.method === "PUT" ? answer(204) : answer(201, { id: 1 });
  });
  assert.deepEqual(await openTasks(client, strict, [task("NICU")]), [{ id: "10001", key: "RM-1" }]);
  const opened = client.calls.find((c) => c.path === "/rest/servicedeskapi/request").body;
  assert.equal(opened.isAdfRequest, true);
  assert.deepEqual(opened.requestFieldValues.description, task("NICU").description);
});

test("the desk says which of its required fields the app fills on the way in and which it can't fill", async () => {
  const client = jira((call) => {
    if (call.path.startsWith("/rest/servicedeskapi/servicedesk/projectId:")) return answer(200, { id: 4 });
    if (call.path.startsWith("/rest/servicedeskapi/servicedesk/4/requesttype?")) return answer(200, { values: [{ id: 51, name: "Device recall" }] });
    if (call.path === "/rest/servicedeskapi/servicedesk/4/requesttype/51/field") return answer(200, { requestTypeFields: [
      { fieldId: "summary", name: "Summary", required: true }, { fieldId: "description", name: "Description", required: true },
      { fieldId: "customfield_10050", name: "Ward", required: true }, { fieldId: "duedate", name: "Due date", required: false },
    ] });
    if (call.path.startsWith("/rest/api/3/priority/search")) return answer(200, { values: [{ id: "1", name: "Critical" }] });
    return answer(404);
  });
  const desk = await deskOf(client, { id: "10002", key: "RM" });
  assert.deepEqual(desk.needs, ["description"]);
  assert.deepEqual(desk.lacks, ["Ward"]);
});

test("a portal request's words and the Assets objects picked in it are read from Jira's issue", async () => {
  const { requestOf } = await import("../src/app/jira.js");
  const client = jira(() => answer(200, { key: "HELP-1", fields: {
    summary: "BME-20001 won't start",
    description: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Alarm in " }, { type: "text", text: "OR 1", marks: [{ type: "strong" }] }] }] },
    customfield_10800: [{ workspaceId: "206e67ea", id: "206e67ea:77", objectId: "77" }],
    labels: [], priority: { id: "3", name: "Medium" },
  } }));
  assert.deepEqual(await requestOf(client, "HELP-1"), { words: "BME-20001 won't start\nAlarm in OR 1", objects: ["77"] });
});

test("a project where the person can't create requests is told apart from one with no Task type", async () => {
  const meta = (respond) => jira((call) => (call.path === "/rest/api/3/issue/createmeta/HAM/issuetypes" ? respond() : answer(500)));
  const ham = { id: "10010", key: "HAM", name: "HAM" };
  assert.equal(await canOpenTasks(meta(() => answer(404, { errorMessages: ["You cannot create issues in this project."], errors: {} })), ham), "not allowed");
  assert.equal(await canOpenTasks(meta(() => answer(200, { issueTypes: [{ name: "Task" }] })), ham), "yes");
  assert.equal(await canOpenTasks(meta(() => answer(200, { issueTypes: [{ name: "Incident" }] })), ham), "no task type");
});
