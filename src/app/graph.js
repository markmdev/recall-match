// The Teamwork Graph: each recall that names a model the hospital owns goes in as a document, tied to its tasks,
// so Atlassian's search and Rovo can find it. A document holds the FDA's public record and nothing of the
// hospital's: its units stay in Assets and its tasks in Jira, under their own permissions. Nothing goes in until an
// organisation admin adds the app's connector in Atlassian Administration; the app is told the connection then,
// and when it is removed.
import { kvs } from "@forge/kvs";
import { graph } from "@forge/teamwork-graph";
import { createHash } from "node:crypto";
import { fresh } from "./recalls.js";
import { myRecalls, recallPage } from "./views.js";

const TYPE = "atlassian:document", CLASS = { I: "Class I", II: "Class II", III: "Class III" };
const id = (event) => "fda-recall-event-" + event;

function document(page) {
  const numbers = page.lines.map((l) => l.number);
  return {
    schemaVersion: "2.0", id: id(page.event),
    displayName: `Device recall ${numbers[0]}${numbers.length > 1 ? ` and ${numbers.length - 1} more` : ""}: ${page.firm}`,
    description: `FDA medical device recall, ${CLASS[page.class] ?? "not classed yet"}, posted ${page.posted}. ${page.product}`.slice(0, 500),
    url: page.fda, createdAt: page.posted + "T00:00:00+00:00",
    permissions: [{ accessControls: [{ principals: [{ type: "ATLASSIAN_WORKSPACE" }] }] }],
    associations: { set: [{ associationType: "issueIdOrKeys", values: page.units.filter((u) => u.task).map((u) => u.task.key) }] },
    [TYPE]: {
      type: { category: "DOCUMENT", mimeType: "text/html" },
      content: {
        mimeType: "text/plain",
        text: [
          `FDA medical device recall ${numbers.join(", ")} (recall event ${page.event}). ${CLASS[page.class] ?? "Not classed yet"}. Posted ${page.posted}. Recalling firm: ${page.firm}.`,
          ...page.lines.map((l) => `Product (${l.number}): ${l.product}`),
          `Reason: ${page.reason}`,
          page.action ? `What the maker asks for: ${page.action}` : "",
        ].filter(Boolean).join("\n").slice(0, 60000),
      },
      labels: ["device-recall", page.class ? "class-" + page.class.toLowerCase() : "not-classed"],
    },
  };
}

/**
 * Sends the recalls whose document changed since it was last sent: a new recall, a class the FDA gave since, a new
 * task. Returns what the page says of the graph, or null when no admin has connected it.
 */
export async function sendRecalls() {
  const connection = await kvs.get("connection");
  if (!connection) return null;
  await fresh();
  const sent = (await kvs.get("graph"))?.sent ?? {}, now = new Date(), changed = [];
  const events = await myRecalls(), gone = Object.keys(sent).filter((event) => !events.some((e) => e.event === event));
  for (let n = 0; n < gone.length; n += 100) await graph.deleteObjectsByExternalId({ objectType: TYPE, externalIds: gone.slice(n, n + 100).map(id), connectionId: connection.connectionId });
  for (const event of gone) delete sent[event];
  for (const { event } of events) {
    const made = document(await recallPage(event, { live: false })), mark = createHash("sha1").update(JSON.stringify(made)).digest("hex");
    if (sent[event] === mark) continue;
    sent[event] = mark;
    changed.push({ ...made, updateSequenceNumber: Math.floor(now.getTime() / 1000), lastUpdatedAt: now.toISOString(), associations: { ...made.associations, lastUpdatedAt: now.toISOString() } });
  }
  let refused = 0;
  for (let n = 0; n < changed.length; n += 100) {
    const answer = await graph.setObjects({ objects: changed.slice(n, n + 100), connectionId: connection.connectionId });
    if (!answer.success) throw new Error("The Teamwork Graph did not take the recalls: " + answer.error);
    if (answer.results?.rejected?.length) console.error("documents the graph refused", JSON.stringify(answer.results.rejected).slice(0, 800));
    refused += answer.results?.rejected?.length ?? 0;
  }
  const state = { at: changed.length || gone.length ? now.toISOString() : (await kvs.get("graph"))?.at, sent, refused };
  await kvs.set("graph", state);
  return state;
}

/** Takes the hospital's recalls out again, when its list is removed. */
export async function removeRecalls() {
  const connection = await kvs.get("connection"), sent = Object.keys((await kvs.get("graph"))?.sent ?? {});
  for (let n = 0; connection && n < sent.length; n += 100) await graph.deleteObjectsByExternalId({ objectType: TYPE, externalIds: sent.slice(n, n + 100).map(id), connectionId: connection.connectionId });
  await kvs.delete("graph");
}

/** Atlassian tells the app when an admin adds, changes or removes its connection. It empties the graph itself on a removal. */
export async function connectionChanged(request) {
  if (request.action === "DELETED") {
    await kvs.delete("connection");
    await kvs.delete("graph");
  } else {
    await kvs.set("connection", { connectionId: request.connectionId, name: request.name });
    if ((await kvs.get("setup"))?.ready) await sendRecalls();
  }
  return { success: true };
}
