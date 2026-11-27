// Recall Match on Forge: what the page asks for (the resolver) and the long work (the queue's consumer).
import { Queue } from "@forge/events";
import { kvs } from "@forge/kvs";
import Resolver from "@forge/resolver";
import { readFileSync } from "node:fs";
import { addUnits, fieldsOf, lists, makeList, removeList, typesOf, workspace } from "./app/assets.js";
import { EXAMPLES, catchOut, recallForForm } from "./app/catch.js";
import { empty, keep, listKey, ready, restore, rows, run } from "./app/db.js";
import { connectionChanged, removeRecalls, sendRecalls } from "./app/graph.js";
import { asApp, asUser, rest } from "./app/http.js";
import { addDepartments, canOpenTasks, closeTask, deskOf, makeProject, removeProject, requestOf, serviceProjects } from "./app/jira.js";
import { checkedUpTo, known, search } from "./app/recalls.js";
import { decide, runCheck, runWeek, undo } from "./app/run.js";
import { OUTCOMES } from "./app/outcomes.js";
import { done } from "./app/tasks.js";
import { looseLinks, myRecalls, recallPage, results } from "./app/views.js";
import { ward } from "./app/ward.js";
import { reclassKept } from "./app/week.js";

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
    if (error.status === 401 || error.status === 403) return { problem: "Only a Jira admin can do this: it makes an Assets list and a service project. Ask your site's admin to press it." };
    return { problem: String(error.message ?? error) };
  }
};

const isAdmin = async () => (await rest(asUser(), "GET", "/rest/api/3/mypermissions?permissions=ADMINISTER")).permissions.ADMINISTER.havePermission;

const admin = (doing, make) => async (request) => ((await isAdmin()) ? make(request) : { problem: `Only a Jira admin can ${doing}.` });

const withRecalls = (make) => async (request) => { await known(); return make(request); };

/** Starts long work in the queue, unless some is running. */
async function start(kind) {
  const run = await kvs.get("run");
  if (run && !run.done && !run.failed && Date.now() - new Date(run.started).getTime() < 900000) return;
  await kvs.set("run", { kind, step: "Waiting to start", started: now() });
  await queue.push({ body: { kind } });
}

resolver.define("home", async () => {
  const setup = await kvs.get("setup"), store = await known(), week = await kvs.get("week");
  return {
    from: store.from, to: checkedUpTo(store, week), lines: store.recalls.length, events: new Set(store.recalls.map((r) => r.event)).size,
    records: (await kvs.get("schema")) ? Number((await rows("SELECT COUNT(*) AS n FROM records"))[0].n) : 0,
    setup: setup ? { sample: Boolean(setup.sample), name: setup.name ?? null, project: setup.project ?? null, units: setup.units ?? 0, ready: Boolean(setup.ready) } : null,
    run: (await kvs.get("run")) ?? null,
  };
});

resolver.define("recalls.search", withRecalls(({ payload }) => search(String(payload?.words ?? ""))));
resolver.define("recalls.form", withRecalls(({ payload }) => recallForForm(String(payload?.number ?? ""))));
resolver.define("catch.examples", () => Promise.all(EXAMPLES.map(async (e) => ({ ...e, recall: await recallForForm(e.recall) }))));
resolver.define("catch.ask", withRecalls(({ payload }) => catchOut(payload ?? {})));

// "Load a sample hospital", a step to a call: the list and the project are made as the admin who pressed the
// button, and the rest is the app's own work, done in the queue.
resolver.define("sample.step", guarded(async ({ payload, context }) => {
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
}));

// A hospital's own list: which list in Assets, which of its fields hold the serial, the model and the maker, and
// the service project its tasks go to. Nothing is made, and nothing of the hospital's is ever deleted.
resolver.define("own.lists", () => lists(asApp()));
resolver.define("own.types", ({ payload }) => typesOf(asApp(), String(payload.schemaId)));
resolver.define("own.fields", ({ payload }) => fieldsOf(asApp(), String(payload.typeId)));
resolver.define("own.projects", guarded(() => serviceProjects(asUser())));

resolver.define("own.use", guarded(admin("say which list the app checks", async ({ payload }) => {
  const { schema, type, fields, project } = payload;
  if (await kvs.get("setup")) return { problem: "A list is being checked already. Remove it first." };
  if (!fields?.serial || !fields.model || !fields.maker) return { problem: "Say which fields hold the serial number, the model and the maker." };
  const can = await canOpenTasks(asApp(), project);
  if (can === "not allowed") return { problem: `The app isn't allowed to create requests in ${project.name}. Pick another project, or give the "Create work items" permission in ${project.name} to atlassian-addons-project-access, the role apps act through.` };
  if (can === "no task type") return { problem: `${project.name} has no work type called "Task", which the app opens. Pick another project, or add that type to it.` };
  const chosen = { id: String(project.id), key: project.key, name: project.name };
  const desk = await deskOf(asUser(), chosen).catch((error) => {
    if (error.status === 401 || error.status === 403) return null;
    throw error;
  });
  if (!desk) return { problem: `You can't add a request type to ${project.name}, and the app opens its requests there under its own, "Device recall". Pick another project, or add yourself to ${project.name} with the role Administrators, in its space settings under People and access.` };
  if (desk.lacks.length) return { problem: `${project.name}'s work type "Task" requires ${desk.lacks.join(", ")}, which the app can't fill in. Pick another project, or make ${desk.lacks.length > 1 ? "those fields" : "that field"} optional for "Task".` };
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

resolver.define("setup.remove", guarded(async () => {
  const setup = await kvs.get("setup");
  if (setup?.sample) {
    if (setup.project) await removeProject(asUser(), setup.project).catch((error) => { if (error.status !== 404) throw error; });
    if (setup.list) await removeList(asUser(), setup.list).catch((error) => { if (error.status !== 404) throw error; });
  }
  if (setup?.ready) await removeRecalls();
  if (await kvs.get("schema")) {
    await ready();
    if (setup?.list && !setup.sample) await keep(listKey(setup.list));
    await empty();
    if (setup?.sample) await run("DELETE FROM records WHERE sample = 1");
  }
  const week = await kvs.get("week");
  if (week) {
    const { named, opened, moved, ...fromTheFda } = week;
    await kvs.set("week", fromTheFda);
  }
  for (const key of ["setup", "run"]) await kvs.delete(key);
  return { done: true };
}));

resolver.define("run.status", async () => (await kvs.get("run")) ?? null);
resolver.define("week.run", guarded(admin("run the weekly check", async () => { await start("week"); return { done: true }; })));
resolver.define("results", withRecalls(() => results()));
resolver.define("links", withRecalls(() => looseLinks()));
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
resolver.define("recalls.mine", withRecalls(() => myRecalls()));
resolver.define("recall.page", withRecalls(({ payload }) => recallPage(String(payload.event))));

resolver.define("task.close", withRecalls(guarded(async ({ payload }) => {
  const { unit, event, outcome } = payload, note = String(payload.note ?? "").trim();
  if (!OUTCOMES[outcome]) return { problem: "Say what was done with the unit." };
  const [task] = await rows("SELECT issue_key, outcome FROM tasks WHERE unit_id = ? AND event = ?", String(unit), String(event));
  if (!task) return { problem: "This unit has no task for this recall." };
  const person = await rest(asUser(), "GET", "/rest/api/3/myself"), by = person.displayName, at = now();
  await closeTask(asUser(), task.issue_key, done(OUTCOMES[outcome] + "." + (note ? " " + note : ""), by, at, person.timeZone));
  await run("UPDATE tasks SET outcome = ?, note = ?, closed_by = ?, closed_at = ? WHERE unit_id = ? AND event = ?", outcome, note, by, at, String(unit), String(event));
  return recallPage(String(event));
})));

resolver.define("recall.close", withRecalls(guarded(admin("close a recall's record", async ({ payload }) => {
  const event = String(payload.event);
  const [open] = await rows("SELECT COUNT(*) AS n FROM tasks WHERE event = ? AND outcome IS NULL", event);
  if (Number(open.n)) return { problem: "Some of this recall's units have no answer yet." };
  const page = await recallPage(event, { live: false });
  if (!page) return { problem: "No unit on the list is on this recall now, so there is nothing to record." };
  const at = now(), by = await me(), setup = await kvs.get("setup");
  await run("REPLACE INTO closed (event, closed_at, closed_by) VALUES (?, ?, ?)", event, at, by);
  await run("INSERT INTO records (event, closed_at, closed_by, list, sample, body) VALUES (?, ?, ?, ?, ?, ?)", event, at, by, setup.sample ? "The sample hospital" : setup.name, setup.sample ? 1 : 0, JSON.stringify({ ...page, closed: { event, closed_at: at, closed_by: by } }));
  return recallPage(event);
}))));

resolver.define("records", async () => {
  if (!(await kvs.get("schema"))) return [];
  await ready();
  return (await rows("SELECT event, closed_at, closed_by, list, body FROM records ORDER BY closed_at DESC")).map((r) => {
    const { lines, firm, class: recallClass, posted, units } = JSON.parse(r.body);
    return { event: r.event, at: r.closed_at, by: r.closed_by, list: r.list, numbers: lines.map((l) => l.number), firm, product: lines[0]?.product, class: recallClass, posted, units: units.filter((u) => u.task).length };
  });
});
resolver.define("record", async ({ payload }) => {
  if (!(await kvs.get("schema"))) return null;
  await ready();
  const [r] = await rows("SELECT body FROM records WHERE event = ? AND closed_at = ?", String(payload.event), String(payload.at));
  return r ? JSON.parse(r.body) : null;
});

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
    if (kind === "week") await kvs.set("week", { at: now(), ...result.week, opened: result.opened });
    if (setup.kept) await reclassKept(setup.kept);
    await kvs.set("setup", { ...setup, kept: undefined, units: result.units, ready: true });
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
