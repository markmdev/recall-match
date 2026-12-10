// The Teamwork Graph: each recall that names a model the hospital owns goes in as a document, so Atlassian's search
// and Rovo can find it. A document holds the FDA's public record and nothing of the hospital's, and is tied to none
// of its requests: a graph document's access is set by principals the connector itself sends (its own users and
// groups, the whole workspace, or a container of its own), none of which is "whoever may see this Jira work", so a
// link to the requests would show who can't see them which recalls the hospital is working on. Its units stay in
// Assets and its requests in Jira, under their own permissions. Nothing goes in until an organisation admin adds the
// app's connector in Atlassian Administration; the app is told the connection then, and when it is removed.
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

// What the app keeps of the graph: { v, sent, refused, purge, probe, at }. sent: for each recall event Atlassian
// accepted, the hash of the document it accepted; null for one whose acceptance isn't known, so the next send sends
// it again. refused: each event Atlassian turned away, with why. purge: documents an earlier version sent, tied to the
// hospital's requests, to delete before anything else goes in. probe: one accepted document looked up by its id, and
// whether search has it. A document stays tracked until Atlassian confirms it deleted it.
const VERSION = 3;

async function state() {
  const kept = (await kvs.get("graph")) ?? {};
  if (kept.v === VERSION) return kept;
  return { v: VERSION, sent: {}, refused: {}, purge: Object.keys(kept.sent ?? {}), probe: null, at: kept.at };
}

/**
 * Deletes these recall events' documents, a hundred at a time, and forgets each batch only once Atlassian says it
 * deleted it. A batch it refuses stays in kept, which is saved, and the error says so: the next try deletes it again.
 */
async function drop(kept, connection, events) {
  for (let n = 0; n < events.length; n += 100) {
    const part = events.slice(n, n + 100);
    const answer = await graph.deleteObjectsByExternalId({ objectType: TYPE, externalIds: part.map(id), connectionId: connection.connectionId }).catch((error) => ({ success: false, error: String(error.message ?? error) }));
    if (!answer?.success) {
      await kvs.set("graph", kept);
      throw new Error(`The Teamwork Graph didn't delete ${part.length === 1 ? "a recall document" : `${part.length} recall documents`}${answer?.error ? `: ${answer.error}` : ""}. They stay listed here, and the next try deletes them again.`);
    }
    for (const event of part) { delete kept.sent[event]; delete kept.refused[event]; }
    kept.purge = (kept.purge ?? []).filter((event) => !part.includes(event));
  }
}

/** The documents an answer of Atlassian's names, by the id the app gave each, wherever in the answer's id it sits. */
const named = (list, keyOf) => new Map(list.map((item) => [Object.values(keyOf(item) ?? {}).map((v) => String(v).match(/fda-recall-event-[0-9A-Za-z]+/)?.[0]).find(Boolean), item]).filter(([key]) => key));

/**
 * Which of the documents sent Atlassian accepted, and which it refused with why. Atlassian's docs don't fix the shape
 * of the ids in its answer, so when its accepted ids don't name the app's own, the accepted are the rest of what was
 * sent, provided every refusal is named and the counts add up. Otherwise a document counts as accepted only by name.
 */
function answered(results, sent) {
  const acc = results?.accepted ?? [], rej = results?.rejected ?? [];
  const rejected = named(rej, (r) => r.key?.entityId);
  let accepted = new Set(named(acc, (a) => a.entityId).keys());
  if (accepted.size < acc.length && rejected.size === rej.length && acc.length + rej.length === sent.length) accepted = new Set(sent.filter((objectId) => !rejected.has(objectId)));
  return { accepted, rejected };
}

/**
 * Looks up one accepted document by its id, and asks whether Atlassian's search has indexed it: the page says the
 * recalls can be found only once one has been. Returns { event, stored, index, at }, or null with nothing accepted.
 */
export async function probe(kept, connection) {
  const event = Object.keys(kept.sent).find((e) => kept.sent[e]);
  if (!event) return null;
  const at = new Date().toISOString(), externalId = id(event);
  const found = await graph.getObjectByExternalId({ objectType: TYPE, externalId, connectionId: connection.connectionId }).catch((error) => ({ success: false, error: String(error.message ?? error) }));
  const status = found.success && found.object ? await graph.getObjectIndexStatusByExternalId({ objectType: TYPE, externalId, connectionId: connection.connectionId }).catch(() => null) : null;
  return { event, stored: Boolean(found.success && found.object), index: status?.success ? status.status : "UNKNOWN", at };
}

/**
 * Sends the recalls whose document changed since Atlassian last accepted it: a new recall, a class the FDA gave since,
 * a new task, or one Atlassian refused before. Only a document Atlassian accepted is marked sent, so a refused one goes
 * again next time. Returns what the page says of the graph, or null when no admin has connected it.
 */
export async function sendRecalls() {
  const connection = await kvs.get("connection");
  if (!connection) return null;
  await fresh();
  const kept = await state(), now = new Date(), changed = [];
  await drop(kept, connection, kept.purge ?? []);
  const events = await myRecalls({ live: false }), gone = Object.keys(kept.sent).filter((event) => !events.some((e) => e.event === event));
  await drop(kept, connection, gone);
  for (const { event } of events) {
    const made = document(await recallPage(event, { live: false })), mark = createHash("sha1").update(JSON.stringify(made)).digest("hex");
    if (kept.sent[event] === mark) continue;
    changed.push({ event, mark, object: { ...made, updateSequenceNumber: Math.floor(now.getTime() / 1000), lastUpdatedAt: now.toISOString() } });
  }
  for (let n = 0; n < changed.length; n += 100) {
    const part = changed.slice(n, n + 100);
    const answer = await graph.setObjects({ objects: part.map((c) => c.object), connectionId: connection.connectionId });
    if (!answer.success) {
      await kvs.set("graph", kept);
      throw new Error("The Teamwork Graph did not take the recalls: " + answer.error);
    }
    const { accepted, rejected } = answered(answer.results, part.map((c) => id(c.event)));
    if (rejected.size) console.error("documents the graph refused", JSON.stringify(answer.results.rejected).slice(0, 800));
    for (const c of part) {
      const objectId = id(c.event);
      if (accepted.has(objectId)) { kept.sent[c.event] = c.mark; delete kept.refused[c.event]; continue; }
      kept.sent[c.event] = kept.sent[c.event] ?? null;
      kept.refused[c.event] = rejected.has(objectId) ? (rejected.get(objectId).errors ?? []).map((e) => e.message).join("; ") || "refused, with no reason given" : "not confirmed by Atlassian";
    }
  }
  if (changed.length || gone.length) kept.at = now.toISOString();
  if (changed.length || !kept.probe) kept.probe = await probe(kept, connection);
  await kvs.set("graph", kept);
  return { ...kept, refused: Object.keys(kept.refused).length };
}

/**
 * What the result page says of the graph: { connected, accepted, waiting, refused: [{ number, why }], probe }. A
 * document waits when it was sent and Atlassian's acceptance isn't known. Until one accepted document is indexed,
 * it is looked up again, at most once a minute, so the page says it can be found only once it can.
 */
export async function graphView(numberOf) {
  const connection = await kvs.get("connection");
  if (!connection) return { connected: false, accepted: 0, waiting: 0, refused: [], probe: null };
  const kept = await state(), sent = Object.values(kept.sent);
  if (kept.probe?.index !== "INDEXED" && sent.some(Boolean) && Date.now() - new Date(kept.probe?.at ?? 0).getTime() > 60000) {
    kept.probe = await probe(kept, connection);
    await kvs.set("graph", kept);
  }
  return {
    connected: true, accepted: sent.filter(Boolean).length, waiting: Object.keys(kept.sent).filter((event) => !kept.sent[event] && !kept.refused[event]).length,
    refused: Object.entries(kept.refused).map(([event, why]) => ({ number: numberOf(event), why })), probe: kept.probe ? { ...kept.probe, number: numberOf(kept.probe.event) } : null,
  };
}

/** Takes the hospital's recalls out again, when its list is removed. Throws, keeping what is left, when Atlassian refuses. */
export async function removeRecalls() {
  const connection = await kvs.get("connection");
  if (connection) {
    const kept = await state();
    await drop(kept, connection, [...new Set([...(kept.purge ?? []), ...Object.keys(kept.sent)])]);
  }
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
