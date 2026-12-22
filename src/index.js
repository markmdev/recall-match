// Recall Match on Forge: what the page asks for (the resolver) and the long work (the queue's consumer).
import { Queue } from "@forge/events";
import { kvs } from "@forge/kvs";
import Resolver from "@forge/resolver";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { addUnits, fieldsOf, lists, makeList, removeList, typesOf, workspace } from "./app/assets.js";
import { EXAMPLES, catchOut, lookUp, recallForForm } from "./app/catch.js";
import { empty, keep, listKey, ready, restore, rows, run } from "./app/db.js";
import { connectionChanged, graphView, removeRecalls, sendRecalls } from "./app/graph.js";
import { NOT_YOURS, isAdmin } from "./app/access.js";
import { asApp, asUser, rest } from "./app/http.js";
import { addDepartments, canOpenTasks, closeTask, deskOf, makeProject, noteTask, removeProject, reopenTask, requestOf, serviceProjects } from "./app/jira.js";
import { known } from "./app/recalls.js";
import { decide, runCheck, runWeek, undo } from "./app/run.js";
import { OUTCOMES } from "./app/outcomes.js";
import { done, notFound } from "./app/tasks.js";
import { coverage, inJira, looseLinks, myRecalls, recallPage, record, results } from "./app/views.js";
import { ward } from "./app/ward.js";
import { reclassKept } from "./app/week.js";
import { UNKNOWN } from "./check/words.js";

const resolver = new Resolver();
const queue = new Queue({ key: "jobs" });
const now = () => new Date().toISOString();
const me = async () => (await rest(asUser(), "GET", "/rest/api/3/myself")).displayName;

/** What a person can't do says so in words, not as a failed call. */
const guarded = (make) => async (request) => {
  try {
    return await make(request);
  } catch (error) {
    console.error(error);
    if (error.status === 401 || error.status === 403) return { problem: "Only a Jira admin can do this: it makes an Assets list and a service space. Ask your site's admin to press it." };
    return { problem: String(error.message ?? error) };
  }
};

const admin = (doing, make) => async (request) => ((await isAdmin(asUser())) ? make(request) : { problem: `Only a Jira admin can ${doing}.` });

/** Whether a unit has left the equipment list the app last read. */
const offList = async (unit) => !(await rows("SELECT id FROM units WHERE id = ?", unit)).length;

const withRecalls = (make) => async (request) => { await known(); return make(request); };

/** A page that shows the hospital's units, its records or its Assets listings: for Jira admins only. */
const seeing = (make) => async (request) => ((await isAdmin(asUser())) ? make(request) : { problem: NOT_YOURS });

/** Starts long work in the queue, unless some is running. */
async function start(kind) {
  const run = await kvs.get("run");
  if (run && !run.done && !run.failed && Date.now() - new Date(run.started).getTime() < 900000) return run;
  await kvs.set("run", { kind, step: "Waiting to start", started: now() });
  await queue.push({ body: { kind } });
}

// Anyone who opens the app sees what recalls it has; only a Jira admin sees what list it checks, how its last run
// went and how many records it keeps.
resolver.define("home", async () => {
  const setup = await kvs.get("setup"), store = await known(), week = await kvs.get("week");
  if (!(await isAdmin(asUser()))) return { ...coverage(store, week), admin: false, records: 0, setup: setup ? { hidden: true } : null, run: null };
  return {
    ...coverage(store, week), admin: true,
    records: (await kvs.get("schema")) ? Number((await rows("SELECT COUNT(*) AS n FROM records"))[0].n) : 0,
    setup: setup ? { sample: Boolean(setup.sample), name: setup.name ?? null, project: setup.project ?? null, units: setup.units ?? 0, ready: Boolean(setup.ready) } : null,
    run: (await kvs.get("run")) ?? null,
  };
});

resolver.define("recalls.search", withRecalls(async ({ payload }) => {
  const words = String(payload?.words ?? "").trim();
  // WHY: A tag can also be a public serial. Keep both searches, but only admins may read the equipment list.
  if (words && !UNKNOWN.test(words) && (await kvs.get("setup"))?.ready && await isAdmin(asUser())) {
    const units = await rows("SELECT DISTINCT serial, model FROM units WHERE LOWER(tag) = LOWER(?)", words);
    const tagged = units.map((u) => ({ serial: u.serial?.trim(), model: u.model })).filter((u) => u.serial?.toLowerCase() !== words.toLowerCase());
    if (tagged.length) return { ...await lookUp(words), assetSerials: tagged.filter((u) => u.serial && !UNKNOWN.test(u.serial)) };
  }
  return lookUp(words);
}));
resolver.define("recalls.form", withRecalls(({ payload }) => recallForForm(String(payload?.number ?? ""))));
resolver.define("catch.examples", () => Promise.all(EXAMPLES.map(async (e) => ({ ...e, recall: await recallForForm(e.recall) }))));
resolver.define("catch.ask", withRecalls(({ payload }) => catchOut(payload ?? {})));

// "Load a sample hospital", a step to a call: the list and the project are made as the admin who pressed the
// button, and the rest is the app's own work, done in the queue. Only a Jira admin starts it.
resolver.define("sample.step", guarded(admin("load the sample hospital", async ({ payload, context }) => {
  const setup = (await kvs.get("setup")) ?? { sample: true };
  if (payload.step === "list" && !setup.list) setup.list = await makeList(asUser(), "Sample hospital: clinical equipment");
  if (payload.step === "project" && !setup.project) {
    setup.project = await makeProject(asUser(), "Device recalls (sample hospital)", context.accountId);
    await kvs.set("setup", setup);
  }
  if (payload.step === "project" && !setup.project.desk) {
    setup.project.desk = await deskOf(asUser(), setup.project);
    await kvs.set("setup", setup);
  }
  if (payload.step === "project" && !setup.project.departments) {
    const { units } = JSON.parse(readFileSync("./sample/hospital.json", "utf8"));
    await addDepartments(asUser(), setup.project, [...new Set(units.map((u) => u.owner).filter(Boolean))]);
    setup.project.departments = true;
  }
  await kvs.set("setup", setup);
  if (payload.step === "start" && !setup.ready) await start("load");
  return { done: true };
})));

// A hospital's own list: which list in Assets, which of its fields hold the serial, the model and the maker, and
// the service project its tasks go to. Nothing is made, and nothing of the hospital's is ever deleted.
resolver.define("own.lists", seeing(() => lists(asApp())));
resolver.define("own.types", seeing(({ payload }) => typesOf(asApp(), String(payload.schemaId))));
resolver.define("own.fields", seeing(({ payload }) => fieldsOf(asApp(), String(payload.typeId))));
resolver.define("own.projects", guarded(seeing(() => serviceProjects(asUser()))));

resolver.define("own.use", guarded(admin("say which list the app checks", async ({ payload }) => {
  const { schema, type, fields, project } = payload;
  if (await kvs.get("setup")) return { problem: "A list is being checked already. Remove it first." };
  if (!fields?.serial || !fields.model || !fields.maker) return { problem: "Say which fields hold the serial number, the model and the maker." };
  const can = await canOpenTasks(asApp(), project);
  if (can === "not allowed") return { problem: `The app isn't allowed to create requests in ${project.name}. Pick another space, or give the "Create work items" permission in ${project.name} to atlassian-addons-project-access, the role apps act through.` };
  if (can === "no task type") return { problem: `${project.name} has no work type called "Task", which the app opens. Pick another space, or add that type to it.` };
  const chosen = { id: String(project.id), key: project.key, name: project.name };
  const desk = await deskOf(asUser(), chosen).catch((error) => {
    if (error.status === 401 || error.status === 403) return null;
    throw error;
  });
  if (!desk) return { problem: `You can't add a request type to ${project.name}, and the app opens its requests there under its own, "Device recall". Pick another space, or add yourself to ${project.name} with the role Administrators, in its space settings under People and access.` };
  if (desk.lacks.length) return { problem: `${project.name}'s work type "Task" requires ${desk.lacks.join(", ")}, which the app can't fill in. Pick another space, or make ${desk.lacks.length > 1 ? "those fields" : "that field"} optional for "Task".` };
  const list = { workspaceId: await workspace(asApp()), schemaId: String(schema.id), typeId: String(type.id), typeName: type.key, attributes: fields };
  let kept = [];
  if (await kvs.get("schema")) {
    await ready();
    kept = await restore(listKey(list));
  }
  await kvs.set("setup", { sample: false, name: schema.name, project: { ...chosen, desk }, list, ...(kept.length ? { kept } : {}) });
  await start("check");
  return { done: true };
})));

resolver.define("setup.remove", guarded(admin("stop the check on a list", async () => {
  const setup = await kvs.get("setup");
  // The graph first: when Atlassian refuses to delete, nothing else has gone yet, and Remove can simply be pressed again.
  if (setup?.ready) await removeRecalls();
  if (setup?.sample) {
    if (setup.project) await removeProject(asUser(), setup.project).catch((error) => { if (error.status !== 404) throw error; });
    if (setup.list) await removeList(asUser(), setup.list).catch((error) => { if (error.status !== 404) throw error; });
  }
  if (await kvs.get("schema")) {
    await ready();
    if (setup?.list && !setup.sample) await keep(listKey(setup.list));
    await empty();
  }
  const week = await kvs.get("week");
  if (week) {
    const { named, opened, moved, ...fromTheFda } = week;
    await kvs.set("week", fromTheFda);
  }
  for (const key of ["setup", "run"]) await kvs.delete(key);
  return { done: true };
})));

// How the last run went says what the hospital holds (its units, links and requests): for Jira admins only.
resolver.define("run.status", seeing(async () => (await kvs.get("run")) ?? null));
resolver.define("week.run", guarded(admin("run the weekly check", async () => {
  const running = await start("week");
  if (running && running.kind !== "week") return { busy: true, kind: running.kind, problem: "Another check is already running. Wait for it to finish before starting a weekly check." };
  return { done: true };
})));
resolver.define("results", withRecalls(seeing(async () => {
  const shown = await results();
  if (!shown.setup) return shown;
  const store = await known(), numbers = new Map();
  for (const r of store.recalls) if (!numbers.has(r.event) || r.number < numbers.get(r.event)) numbers.set(r.event, r.number);
  return { ...shown, graph: await graphView((event) => numbers.get(event) ?? event) };
})));
resolver.define("links", withRecalls(seeing(() => looseLinks())));
resolver.define("links.decide", withRecalls(guarded(admin("say whether a recall names your model", async ({ payload }) => {
  const said = await decide(payload.link, Boolean(payload.yes), await me());
  if (said.opened.length) await sendRecalls();
  return said;
}))));
resolver.define("links.undo", withRecalls(guarded(admin("change an answer on a model's name", async ({ payload }) => {
  const person = await rest(asUser(), "GET", "/rest/api/3/myself");
  const said = await undo({ maker: String(payload.maker), model: String(payload.model), recall: String(payload.recall) }, person.displayName, person.timeZone);
  await sendRecalls();
  return said;
}))));
resolver.define("recalls.mine", withRecalls(seeing(() => myRecalls())));
resolver.define("recall.page", withRecalls(seeing(({ payload }) => recallPage(String(payload.event)))));

// What was done with a unit is kept only once its task is done in Jira, so the app and Jira never disagree about it.
resolver.define("task.close", withRecalls(guarded(seeing(async ({ payload }) => {
  const { unit, event, outcome } = payload, note = String(payload.note ?? "").trim();
  if (!OUTCOMES[outcome]) return { problem: "Say what was done with the unit." };
  const [task] = await rows("SELECT issue_key, outcome FROM tasks WHERE unit_id = ? AND event = ?", String(unit), String(event));
  if (!task?.issue_key) return { problem: "This unit has no task for this recall." };
  if (outcome === "clear" && !note && (await rows("SELECT 1 FROM answers WHERE unit_id = ? AND event = ? AND answer = 'yes'", String(unit), String(event))).length) return { problem: "This unit is on the recall's list. Say why the recall doesn't apply to it." };
  const person = await rest(asUser(), "GET", "/rest/api/3/myself"), by = person.displayName, at = now();
  // A unit gone from the list whose request is gone from Jira gets no new request: what was done is recorded here.
  let missing = false;
  if (await offList(String(unit))) {
    const jira = await inJira([task]);
    if (jira === null) return { problem: "Jira didn't answer, so the app can't tell whether the request is gone. Try again in a moment." };
    missing = !jira[task.issue_key];
  }
  const shut = missing ? null : await closeTask(asUser(), task.issue_key, done(OUTCOMES[outcome] + "." + (note ? " " + note : ""), by, at, person.timeZone));
  if (shut?.stuck) return { problem: `Nothing was recorded: Jira has no way to move ${task.issue_key} to done from "${shut.stuck}". Close ${task.issue_key} in Jira, or ask the space's admin to add a move to Done, then record what was done here.`, key: task.issue_key };
  // WHY: a revised outcome needs a fresh closure. The previous record stays in history.
  if (task.outcome) await run("DELETE FROM closed WHERE event = ?", String(event));
  await run("UPDATE tasks SET outcome = ?, note = ?, closed_by = ?, closed_at = ?, jira_status = ?, jira_moved = ?, jira_missing = ? WHERE unit_id = ? AND event = ?", outcome, note, by, at, shut?.status ?? null, shut ? Number(shut.moved) : null, missing ? 1 : null, String(unit), String(event));
  return recallPage(String(event));
}))));

// A unit someone looked for and didn't find: the search is noted on its task, which stays open in Jira. A request
// Jira holds as done is moved back out of done first, or nothing is recorded and the person is told to reopen it.
resolver.define("task.notFound", withRecalls(guarded(seeing(async ({ payload }) => {
  const { unit, event } = payload, note = String(payload.note ?? "").trim();
  if (!note) return { problem: "Say where you looked, so the next person knows." };
  const [task] = await rows("SELECT issue_key, outcome FROM tasks WHERE unit_id = ? AND event = ?", String(unit), String(event));
  if (!task?.issue_key) return { problem: "This unit has no task for this recall." };
  if (task.outcome) return { problem: "This unit's task is already closed with what was done." };
  const open = await reopenTask(asUser(), task.issue_key);
  if (open.stuck) return { problem: `Nothing was recorded: ${task.issue_key} is done in Jira — reopen it to keep searching. Jira offers you no move out of "${open.stuck}"; reopen it in Jira, or ask the space's admin to, then record the search here.`, key: task.issue_key };
  const person = await rest(asUser(), "GET", "/rest/api/3/myself"), by = person.displayName, at = now();
  await noteTask(asUser(), task.issue_key, notFound(note, by, at, person.timeZone));
  await run("UPDATE tasks SET searched_by = ?, searched_at = ?, searched_note = ?, searched_reopened = ? WHERE unit_id = ? AND event = ?", by, at, note, open.moved ? open.status : null, String(unit), String(event));
  return recallPage(String(event));
}))));

// A request Jira no longer returns (deleted, or out of the app's sight, which Jira doesn't tell apart): the next check
// opens a new request for the unit. Its task keeps the old request, and what was recorded on it, until Jira has
// opened the new one; the old request and what was recorded on it stay beside the unit for good.
resolver.define("task.replace", withRecalls(guarded(admin("open a new request", async ({ payload }) => {
  const unit = String(payload.unit), event = String(payload.event);
  const [task] = await rows("SELECT * FROM tasks WHERE unit_id = ? AND event = ?", unit, event);
  if (!task?.issue_key) return { problem: "This unit has no task for this recall." };
  const jira = await inJira([task]);
  if (jira === null) return { problem: "Jira didn't answer, so the app can't tell whether the request is gone. Try again in a moment." };
  if (jira[task.issue_key]) return { problem: `${task.issue_key} is in Jira, so the app keeps it.` };
  if (await offList(unit)) return { problem: `This unit is no longer on the equipment list, so the app opens no new request for it. Restore ${task.issue_key} from Jira's trash, or record what was done with the unit here.` };
  await run("REPLACE INTO replaced (unit_id, event, issue_key, task, replaced_by, replaced_at) VALUES (?, ?, ?, ?, ?, ?)", unit, event, task.issue_key, JSON.stringify(task), await me(), now());
  await run("DELETE FROM closed WHERE event = ?", event);
  await start("check");
  return recallPage(event);
}))));

resolver.define("recall.close", withRecalls(guarded(admin("close a recall's record", async ({ payload }) => {
  const event = String(payload.event);
  const page = await recallPage(event);
  if (!page) return { problem: "No unit on the list is on this recall now, so there is nothing to record." };
  if (page.holds.length) return { problem: page.holds.map((h) => h.says).join(" ") };
  if (page.savedRecord) return page;
  // The close is named first, once (closures' key), then the record, then the mark that the recall is closed. A close
  // cut off anywhere is closed again by the same press onto the same record, and two presses at once agree on one.
  const setup = await kvs.get("setup"), list = setup.sample ? "Sample hospital" : setup.name;
  const closure = createHash("sha1").update(JSON.stringify(page.units.map((u) => [u.unit.id, u.task && [u.task.key, u.task.outcome, u.task.note, u.task.by, u.task.at]]))).digest("hex");
  const [last] = await rows("SELECT closed_at, closed_by, body FROM records WHERE event = ? AND list = ? ORDER BY closed_at DESC LIMIT 1", event, list);
  let at, by;
  if (last && JSON.parse(last.body).closure === closure) ({ closed_at: at, closed_by: by } = last);
  else {
    const follows = last?.closed_at ?? "", named = () => rows("SELECT closed_at, closed_by FROM closures WHERE event = ? AND list = ? AND follows = ? AND closure = ?", event, list, follows, closure);
    let [close] = await named();
    if (!close) {
      const refused = await run("INSERT INTO closures (event, list, follows, closure, closed_at, closed_by) VALUES (?, ?, ?, ?, ?, ?)", event, list, follows, closure, now(), await me()).then(() => null, (error) => error);
      [close] = await named();                    // another press may have named it first: its close is this one
      if (!close) throw refused;
    }
    ({ closed_at: at, closed_by: by } = close);
    await run("REPLACE INTO records (event, closed_at, closed_by, list, sample, body) VALUES (?, ?, ?, ?, ?, ?)", event, at, by, list, setup.sample ? 1 : 0, JSON.stringify({ ...page, holds: undefined, reopened: undefined, closure, closed: { event, closed_at: at, closed_by: by } }));
  }
  await run("REPLACE INTO closed (event, closed_at, closed_by) VALUES (?, ?, ?)", event, at, by);
  return recallPage(event);
}))));

resolver.define("records", seeing(async () => {
  if (!(await kvs.get("schema"))) return [];
  await ready();
  return (await rows("SELECT event, closed_at, closed_by, list, sample, body FROM records ORDER BY closed_at DESC")).map((r) => {
    const { lines, firm, class: recallClass, posted, units } = JSON.parse(r.body);
    return { event: r.event, at: r.closed_at, by: r.closed_by, list: r.list, sample: Boolean(Number(r.sample)), numbers: lines.map((l) => l.number), firm, product: lines[0]?.product, class: recallClass, posted, units: units.filter((u) => u.task).length };
  });
}));
resolver.define("record", seeing(async ({ payload }) => {
  if (!(await kvs.get("schema"))) return null;
  await ready();
  return record(String(payload.event), String(payload.at));
}));

export const handler = resolver.getDefinitions();

const help = new Resolver();
help.define("ward", async ({ context }) => ward(await requestOf(asApp(), String(context.extension.request.key))));
export const portal = help.getDefinitions();

/** The queue's consumer: the sample's units into Assets, the check, and the weekly check. */
export async function jobs(event) {
  const { kind } = event.body, started = now();
  const report = (step) => kvs.set("run", { kind, step, started });
  try {
    await report("Getting the app's own records ready");
    await ready();
    const setup = await kvs.get("setup");
    if (kind === "load" && !setup.loaded) {
      const { units } = JSON.parse(readFileSync("./sample/hospital.json", "utf8"));
      await report(`Putting ${units.length} units into Assets`);
      setup.loaded = await addUnits(asApp(), setup.list, units);
      await kvs.set("setup", setup);
    }
    const result = kind === "week" ? await runWeek(report) : await runCheck(report);
    if (kind === "week") await kvs.set("week", { at: now(), ...result.week, opened: result.opened, refused: result.refused });
    if (setup.kept) await reclassKept(setup.kept);
    await kvs.set("setup", { ...setup, kept: undefined, units: result.units, ready: true, checked: now() });
    await report("Putting the recalls into the Teamwork Graph");
    await sendRecalls();
    await kvs.set("run", { kind, started, done: now(), result });
  } catch (error) {
    console.error(error);
    await kvs.set("run", { kind, started, failed: String(error.message ?? error) });
  }
}

export const connection = connectionChanged;

export { serialOnRecall, underRecall } from "./app/rovo.js";

/** Once a week, with nobody signed in. */
export async function weekly() {
  if ((await kvs.get("setup"))?.ready) await start("week");
}
