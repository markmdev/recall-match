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

const { closeTask, noteTask, states } = await import("../src/app/jira.js");
const para = (lead, rest) => ({ type: "paragraph", content: [{ type: "text", text: lead, marks: [{ type: "strong" }] }, { type: "text", text: rest }] });
// One issue in Jira: its status, its description and the moves its workflow offers from there.
const issue = ({ status = "Waiting for support", done = false, moves = [{ id: "31", name: "Resolve", to: { name: "Resolved", statusCategory: { key: "done" } } }], content = [], failMove = false } = {}) => {
  const state = { status, done, content };
  const client = jira((call) => {
    if (call.method === "GET" && call.path.startsWith("/rest/api/3/issue/RM-1?")) return answer(200, { fields: { status: { name: state.status, statusCategory: { key: state.done ? "done" : "indeterminate" } }, description: { type: "doc", version: 1, content: state.content } } });
    if (call.method === "GET" && call.path.startsWith("/rest/api/3/issue/RM-1/transitions")) return answer(200, { transitions: state.done ? [] : moves });
    if (call.method === "PUT") { state.content = call.body.fields.description.content; return answer(204); }
    if (call.method === "POST" && call.path === "/rest/api/3/issue/RM-1/transitions") {
      if (failMove) return answer(500, "Jira fell over");
      const to = moves.find((m) => m.id === call.body.transition.id).to; state.status = to.name; state.done = true; return answer(204);
    }
    return answer(404);
  });
  return { client, state };
};

test("a task whose workflow has no move to done is left as it was, and the close says where it is stuck", async () => {
  const { client, state } = issue({ moves: [{ id: "11", name: "Pending", to: { name: "Pending", statusCategory: { key: "indeterminate" } } }] });
  assert.deepEqual(await closeTask(client, "RM-1", para("What was done: ", "Removed from use.")), { stuck: "Waiting for support" });
  assert.deepEqual(state.content, []);
  assert.equal(client.calls.filter((c) => c.method !== "GET").length, 0);
});

test("a task someone already closed in Jira is not moved again, and gets what was done on its description", async () => {
  const { client, state } = issue({ status: "Closed", done: true });
  assert.deepEqual(await closeTask(client, "RM-1", para("What was done: ", "Removed from use.")), { status: "Closed", moved: false, noted: true });
  assert.equal(state.content[0].content[1].text, "Removed from use.");
  assert.equal(client.calls.filter((c) => c.method === "POST").length, 0);
});

test("a close Jira fails half way can be made again, and what was done is on the description once", async () => {
  const { client, state } = issue({ failMove: true, content: [para("Recalled: ", "the recall's words")] });
  await assert.rejects(closeTask(client, "RM-1", para("What was done: ", "Removed from use.")));
  assert.equal(state.done, false);
  const again = issue({ content: state.content });
  assert.deepEqual(await closeTask(again.client, "RM-1", para("What was done: ", "Returned to the maker.")), { status: "Resolved", moved: true, noted: true });
  assert.deepEqual(again.state.content.map((p) => p.content[0].text), ["What was done: ", "Recalled: "]);
  assert.equal(again.state.content[0].content[1].text, "Returned to the maker.");
});

test("a note that a unit wasn't found leaves the task open", async () => {
  const { client, state } = issue();
  await noteTask(client, "RM-1", para("Not found yet: ", "Looked in 4 East."));
  assert.equal(state.done, false);
  assert.equal(state.content[0].content[1].text, "Looked in 4 East.");
});

test("where tasks stand comes from one bulk fetch that names a deleted task apart instead of failing", async () => {
  const client = jira((call) => answer(200, { issues: [{ key: "RM-1", fields: { status: { name: "Closed", statusCategory: { key: "done" } } } }], issueErrors: [{ issueIdsOrKeys: ["RM-2"], errorMessages: ["Issue does not exist"] }] }));
  assert.deepEqual(await states(client, ["RM-1", "RM-2"]), { "RM-1": { done: true, status: "Closed" } });
  assert.equal(client.calls[0].path, "/rest/api/3/issue/bulkfetch");
});

const { reopenTask } = await import("../src/app/jira.js");
/** A done issue whose workflow offers these moves out of done. */
const doneIssue = (moves) => {
  const state = { status: "Closed", done: true };
  const client = jira((call) => {
    if (call.method === "GET" && call.path.startsWith("/rest/api/3/issue/RM-1?")) return answer(200, { fields: { status: { name: state.status, statusCategory: { key: state.done ? "done" : "indeterminate" } } } });
    if (call.method === "GET" && call.path.startsWith("/rest/api/3/issue/RM-1/transitions")) return answer(200, { transitions: moves });
    if (call.method === "POST" && call.path === "/rest/api/3/issue/RM-1/transitions") { const to = moves.find((m) => m.id === call.body.transition.id).to; state.status = to.name; state.done = to.statusCategory.key === "done"; return answer(204); }
    return answer(404);
  });
  return { client, state };
};

test("a request done in Jira is moved back out of done for a search, by a move its workflow offers", async () => {
  const { client, state } = doneIssue([{ id: "41", name: "Close again", to: { name: "Closed", statusCategory: { key: "done" } } }, { id: "51", name: "Reopen", to: { name: "Waiting for support", statusCategory: { key: "indeterminate" } } }]);
  assert.deepEqual(await reopenTask(client, "RM-1"), { status: "Waiting for support", moved: true });
  assert.equal(state.done, false);
  assert.deepEqual(await reopenTask(client, "RM-1"), { status: "Waiting for support", moved: false }, "an open request isn't moved");
});

test("a request done in Jira with no move out of done is left as it was, and says where it is", async () => {
  const { client, state } = doneIssue([{ id: "41", name: "Close again", to: { name: "Closed", statusCategory: { key: "done" } } }]);
  assert.deepEqual(await reopenTask(client, "RM-1"), { stuck: "Closed" });
  assert.equal(state.done, true);
  assert.equal(client.calls.filter((c) => c.method === "POST").length, 0);
});

const { comment } = await import("../src/app/jira.js");
const { answerChanged, description, summary } = await import("../src/app/tasks.js");
const warmer = { id: "77", tag: "BME-1", type: "Infant warmer", maker: "GE", model: "Panda iRes", serial: "HDJP1", where: "NICU", owner: "NICU" };
const z2358 = { number: "Z-2358-2026", class: "I", firm: "Datex-Ohmeda Inc", reason: "Heater fault.", id: "1" };
const listed = { kind: "list", text: "Serials HDJP1, HDJP2", from: 8, to: 13, noun: "Serial", line: 1, lines: 1 };
const at = "2026-12-10T09:00:00.000Z", told = answerChanged(warmer, z2358, "yes", "check", null, at);
/** A request in Jira: its fields, its comments, and its status, which done() can change at any call. */
const request = ({ done = () => false } = {}) => {
  const issue = { comments: [], next: 1 };
  const client = jira((call, calls) => {
    const status = done(calls.length) ? { name: "Closed", statusCategory: { key: "done" } } : { name: "Waiting for support", statusCategory: { key: "indeterminate" } };
    if (call.method === "GET" && call.path.includes("/comment")) return answer(200, { comments: issue.comments });
    if (call.method === "GET") return answer(200, { fields: { status } });
    if (call.method === "POST") { const made = { id: String(issue.next++), created: new Date().toISOString(), body: call.body.body }; issue.comments.push(made); return answer(201, made); }
    if (call.method === "DELETE") { issue.comments = issue.comments.filter((c) => !call.path.endsWith("/comment/" + c.id)); return answer(204); }
    return answer(500, "no");
  });
  return { issue, client, writes: () => client.calls.filter((c) => c.method !== "GET").map((c) => c.method) };
};

test("a changed answer is a comment: nothing else on the request is written, and a retry finds it instead of adding a second", async () => {
  const r = request();
  assert.deepEqual(await comment(r.client, "RM-1", told, at), { comment: "1" });
  assert.deepEqual(await comment(r.client, "RM-1", told, at), { comment: "1" }, "a try cut off before the app noted it is found by its words");
  assert.deepEqual(r.writes(), ["POST"], "one comment, and no edit of the summary or description");
  assert.match(r.issue.comments[0].body.content[0].content[1].text, /now says "Look at this unit" for this unit, where before it said "Affected"/);
});

test("a request done in Jira gets no comment, and one moved to done while the comment went in has it taken out", async () => {
  const done = request({ done: () => true });
  assert.deepEqual(await comment(done.client, "RM-1", told, at), { done: "Closed" });
  assert.deepEqual(done.writes(), []);
  const racing = request({ done: (n) => n > 2 });        // closed by a person after the app read its status
  assert.deepEqual(await comment(racing.client, "RM-1", told, at), { done: "Closed" });
  assert.deepEqual(racing.writes(), ["POST", "DELETE"]);
  assert.deepEqual(racing.issue.comments, [], "nothing of the app's is left on a done request");
});

test("the comment gives the new answer's own words; the request keeps the summary and description it was opened with", () => {
  const opened = description(warmer, z2358, "yes", listed, "Stop using it.");
  const affected = answerChanged(warmer, z2358, "check", "yes", listed, at);
  const plain = (n) => (n.type === "text" ? n.text : (n.content ?? []).map(plain).join(""));
  assert.deepEqual(affected.content.slice(1), opened.content.slice(0, 3), "the same reason a new request would give");
  assert.match(plain(affected.content[0]), /^Answer changed: Recall Match's check on Dec 10, 2026 now says "Affected"/);
  assert.match(summary(warmer, "yes"), /^Recalled: /);
});
