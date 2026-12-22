import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import { router } from "@forge/bridge";
import React, { useState } from "react";
import { OUTCOMES, RECORDED } from "../../src/app/outcomes.js";
import { ANSWER, NO_LINE, why } from "../../src/check/words.js";
import { alike } from "./alike.js";
import { call, useCall } from "./api.js";
import { device } from "./device.js";
import { Answer, Asks, Clamp, Evidence, Failed, FdaLink, Loading, RecallClass, Unit, Verdict, count, date, whole } from "./parts.jsx";

/** A Not affected row's line marks what the list does name, never the unit: it is labelled so, and not marked as a match. */
const NEAR = { nearest: "Nearest on the list", outside: "The range on the list", list: "The list starts", missing: "The list" };

const SHORT = { removed: "removed from use", corrected: "corrected", returned: "returned", clear: "found clear" };
const MISSING = "missing";

// WHY: a recall opened from a list takes the keyboard to its heading, so the next Tab starts in the recall and not back at the tabs.
const landing = (heading) => heading?.focus({ preventScroll: true });

function Close({ row, event, onDone, searchable = true }) {
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const lost = outcome === MISSING, disputed = outcome === "clear" && row.answer === "yes", needed = lost || disputed;
  const close = async () => {
    setBusy(true);
    setProblem(null);
    const answer = await call(lost ? "task.notFound" : "task.close", { unit: row.unit.id, event, outcome, note }).catch((error) => ({ problem: String(error?.message ?? error) }));
    if (answer.problem) setProblem(answer);
    else { await onDone(); setOutcome(""); setNote(""); }
    setBusy(false);
  };
  return (
    <form className="close" onSubmit={(e) => { e.preventDefault(); if (outcome && (!needed || note.trim()) && !busy) close(); }}>
      <select value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="What was done with the unit">
        <option value="">What was done?</option>
        {Object.entries(OUTCOMES).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
        {searchable && <option value={MISSING}>Not found yet</option>}
      </select>
      <input value={note} onChange={(e) => setNote(e.target.value)} aria-label={lost ? "Where you looked" : disputed ? "Why the recall doesn't apply" : "A note for the record"} placeholder={lost ? "Where you looked (needed)" : disputed ? "Why it doesn't apply (needed)" : "A note for the record (optional)"} />
      <Button type="submit" isDisabled={!outcome || (needed && !note.trim())} isLoading={busy}>{lost ? "Note the search" : "Close the request"}</Button>
      {lost && <p className="small stuck">Its request stays open in Jira, or is reopened.</p>}
      {problem && <p className="problem stuck">{problem.problem}{problem.key && <> <Button onClick={() => router.open("/browse/" + problem.key)}>Open {problem.key} in Jira</Button></>}</p>}
    </form>
  );
}

/** Where a closed task stood in Jira when what was done was recorded. */
const inJira = (t) => (t.jiraMissing ? "recorded here: its request was gone from Jira and the unit from the list" : !t.jira ? "" : t.moved === false ? `already ${t.jira} in Jira when this was recorded` : `moved to ${t.jira} in Jira`);

/** Asks for a new request in place of one Jira no longer returns: the next check opens it, and the old one stays beside the unit. */
function Replace({ u, event, onDone }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const replace = async () => {
    setBusy(true);
    const answer = await call("task.replace", { unit: u.unit.id, event }).catch((error) => ({ problem: String(error?.message ?? error) }));
    if (answer.problem) setProblem(answer.problem); else await onDone();
    setBusy(false);
  };
  return (
    <p className="problem stuck">
      {u.task.key} isn't in Jira any more, or the app can't see it{u.task.outcome ? `, so Jira can't confirm "${RECORDED[u.task.outcome]}"` : ""}. Restore it from Jira's trash, or open a new request: the app checks the list again and opens one, and keeps {u.task.key} and what was recorded on it here. <Button onClick={replace} isLoading={busy}>Open a new request</Button>
      {problem && <> {problem}</>}
    </p>
  );
}

/** What became of the comment that tells a request its unit's answer changed. */
const COMMENT = {
  added: (t) => `Recall Match added a comment to ${t.key} in Jira saying so, and why. Its summary and description still give the earlier answer.`,
  done: (t) => `${t.key} was already done in Jira, so Recall Match added no comment to it.`,
  pending: (t) => `Recall Match hasn't added a comment to ${t.key} in Jira yet${t.commentProblem ? `: ${t.commentProblem}` : ""}. The next check tries again.`,
};

/** A unit's task as it stands: closed with what was done, searched for and not found, or open, and where Jira has it. */
function TaskRow({ u, event, onDone }) {
  const t = u.task, link = <a href={"/browse/" + t.key} onClick={(e) => { e.preventDefault(); router.open("/browse/" + t.key); }}>{t.key}</a>;
  if (t.recordHere) return <div className="task">{link}<p className="problem stuck">{t.key} isn't in Jira any more, or the app can't see it, and this unit is no longer on the equipment list, so no new request opens for it. Restore {t.key} from Jira's trash and close it there, or record what was done here.</p><Close row={u} event={event} onDone={onDone} searchable={false} /></div>;
  if (t.promisedReplace) return <div className="task">{link}<p className="problem stuck">{t.key} isn't in Jira any more, or the app can't see it. A new request opens on the next check, and {t.key} stays here with what was recorded on it.</p></div>;
  if (t.offerReplace) return <div className="task">{link}<Replace u={u} event={event} onDone={onDone} /></div>;
  const reopened = Boolean(t.outcome && t.statusInJira && !t.doneInJira);
  if (t.outcome && !reopened) {
    return <div className="task">{link}<span><b>{RECORDED[t.outcome]}</b>{t.note && <> · {t.note}</>} · {t.by}, {date(t.at)}{inJira(t) && <> · {inJira(t)}</>}</span></div>;
  }
  return (
    <div className="task">
      {link}
      <span>due {date(t.due)}{t.doneInJira ? ` · ${t.statusInJira} in Jira: say what was done` : ""}</span>
      {reopened && <p className="problem stuck">Recorded here as "{RECORDED[t.outcome]}", but {t.key} is {t.statusInJira} in Jira. Close it in Jira, or record what was done again.</p>}
      {t.searched && (t.doneInJira
        ? <p className="problem stuck"><b>Not found yet, and Done in Jira: follow-up still needed.</b> {t.searched.note} · {t.searched.by}, {date(t.searched.at)}. Reopen {t.key} in Jira, or note the search again here and the app reopens it.</p>
        : <p className="searched"><b>Not found yet.</b> {t.searched.note} · {t.searched.by}, {date(t.searched.at)}.{t.searched.reopened ? ` Recall Match reopened ${t.key} in Jira (now ${t.searched.reopened}).` : ""} Its request stays open in Jira until someone records what became of the unit.</p>)}
      <Close row={u} event={event} onDone={onDone} searchable={!t.outcome} />
    </div>
  );
}

/** The record an inspector asks for: each unit, what was done, by whom and when, with the recall's line. */
export function Record({ r }) {
  return (
    <div className="record">
      <div className="recall-top">
        <h2 tabIndex={-1} ref={landing}>Recall record: {whole(r.lines.map((l) => l.number).join(", "))}</h2>
        <div className="recall-header-actions noprint"><Button onClick={() => window.print()}>Print the record</Button></div>
      </div>
      <p>{r.firm.replace(/\.$/, "")}. {r.lines.map((l) => l.product).join(" ")}</p>
      <p>{r.class ? `Class ${r.class}` : "Not classed yet"}, posted by the FDA on {date(r.posted)}. Closed here on {date(r.closed.closed_at)} by {r.closed.closed_by}.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Unit</th><th>The check's answer</th><th>The recall's line</th><th>What was done</th><th>By, on</th></tr></thead>
          <tbody>
            {r.units.map((u) => (
              <tr key={u.unit.id}>
                <td><span className="whole">{u.unit.tag}</span><br />{u.unit.type}, {u.unit.where}<br /><span className="whole">SN {u.unit.serial}</span></td>
                <td><Answer answer={u.answer} /></td>
                <td className="line">{u.quote ? <>{NEAR[u.quote.kind] && <span className="near-label">{NEAR[u.quote.kind]}</span>}{whole(u.quote.text.slice(0, u.quote.from))}<mark className={NEAR[u.quote.kind] ? "near" : undefined}>{whole(u.quote.text.slice(u.quote.from, u.quote.to))}</mark>{whole(u.quote.text.slice(u.quote.to))}</> : u.answer === "yes" ? why(u.answer, null, u.unit.serial) : NO_LINE[u.answer] ?? "The list doesn't name this serial."}</td>
                <td>{u.task ? <><span className={u.task.outcome === MISSING ? "problem" : undefined}>{RECORDED[u.task.outcome]}</span>{u.task.note && <><br />{u.task.note}</>}<br /><span className="whole">{u.task.key}</span>{inJira(u.task) && <><br /><small>{inJira(u.task)}</small></>}</> : "Nothing to do: not on the recall's list"}</td>
                <td>{u.task ? <>{u.task.by}<br />{date(u.task.at)}</> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The record kept when a recall closed, read from where Records reads it. */
function Kept({ event, at }) {
  const [kept, error, reload] = useCall("record", { event, at });
  if (error) return <Failed what="The record" error={error} again={reload} />;
  if (kept === undefined) return <Loading>Loading the record…</Loading>;
  return kept ? <Record r={kept} /> : <p className="problem">The record kept when this recall closed couldn't be found.</p>;
}

function UnitRow({ u, event, fda, onDone, shared }) {
  return (
    <article className="unit-row">
      {shared ? <p className="shared"><Answer answer={u.answer} /> <Unit unit={u.unit} /></p> : <><p><Unit unit={u.unit} /></p><Verdict answer={u.answer} quote={u.quote} id={u.unit.serial} fda={fda} /></>}
      {u.task && !u.task.outcome && u.task.answer && u.task.answer !== u.answer && <p className="small later">Opened under an earlier answer: {ANSWER[u.task.answer]}. {NO_LINE[u.answer] ? "Its Jira request keeps that answer." : "Its Jira request keeps that answer and stays open until someone says what was done."}</p>}
      {u.task && !u.task.outcome && u.task.answerWas && u.task.answer === u.answer && <p className="small later">Changed from {ANSWER[u.task.answerWas]} on {date(u.task.answerChanged)}. {COMMENT[u.task.comment](u.task)}</p>}
      {u.task && <TaskRow u={u} event={event} onDone={onDone} />}
      {(u.replaced ?? []).map((r) => <p key={r.key} className="small later">{r.newKey ? `Replaced ${r.key} with ${r.newKey}` : `A new request was asked for in place of ${r.key}`} on {date(r.replacedAt)}, by {r.replacedBy}: Jira no longer returned it.{r.outcome ? ` Recorded on it: ${RECORDED[r.outcome]}${r.note ? ` (${r.note})` : ""}, by ${r.by} on ${date(r.at)}.` : r.searched ? ` Recorded on it: not found (${r.searched.note}), by ${r.searched.by} on ${date(r.searched.at)}.` : ""}</p>)}
      {u.noRequest && <p className="problem stuck">No request in Jira: Jira refused to open one for this unit, or its request was replaced. The next check asks Jira again; a Jira admin can run it now under Recalls.</p>}
    </article>
  );
}

const FEW = 5;

function Lines({ r }) {
  const [all, setAll] = useState(false);
  if (r.lines.length === 1) return <p className="product">{r.product}</p>;
  return (
    <>
      <ul className="lines">{r.lines.slice(0, all ? undefined : FEW).map((l) => <li key={l.number}><b>{whole(l.number)}</b> {l.product}</li>)}</ul>
      {r.lines.length > FEW && <button type="button" className="toggle" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the first ${FEW}` : `Show all ${r.lines.length}`}</button>}
    </>
  );
}

/** One recall: its units, each with its answer, the recall's line and its task, and the close with its record. */
export function RecallPage({ event, go }) {
  // WHY: every change reads the page again, and only the newest read shows. An answer to an earlier change holds the
  // recall as it stood then, and would undo a later one on the page.
  const [r, error, reload] = useCall("recall.page", { event });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const page = (shown) => <section className="recall-page"><p className="noprint"><Button appearance="subtle" onClick={() => go("recalls")}>← All recalls</Button></p>{shown}</section>;
  if (error) return page(<Failed what="This recall" error={error} again={reload} />);
  if (r === undefined) return page(<Loading>Loading the recall…</Loading>);
  if (!r) return page(<p>None of your units is of a model this recall names.</p>);
  const mine = r.units.filter((u) => u.answer !== "no" || u.task), clear = r.units.filter((u) => u.answer === "no" && !u.task);
  const done = mine.filter((u) => u.task?.outcome), lost = mine.filter((u) => u.task && !u.task.outcome && u.task.searched).length;
  const tally = [...Object.keys(SHORT).map((o) => [done.filter((u) => u.task.outcome === o).length, SHORT[o]]), [lost, "not found yet"]].filter(([n]) => n);
  const holds = r.holds ?? [];
  const close = async () => {
    setBusy(true);
    setProblem(null);
    const answer = await call("recall.close", { event }).catch((e) => ({ problem: String(e?.message ?? e) }));
    if (answer.problem) setProblem(answer.problem); else await reload();
    setBusy(false);
  };
  const ready = holds.length === 0;
  return page(
    <>
      {r.closed ? (r.savedRecord ? <Record r={r.savedRecord} /> : <Kept event={event} at={r.closed.closed_at} />) : (
        <div className="noprint">
          <div className="recall-top">
            <div>
              <h2 tabIndex={-1} ref={landing} title={r.product}>{device(r.product)}</h2>
              <p className="numbers"><RecallClass value={r.class} /> <b>{whole(r.lines.map((l) => l.number).join(", "))}</b></p>
              <p className="firm">{r.firm} · posted {date(r.posted)} · <FdaLink href={r.fda}>the FDA's page</FdaLink></p>
            </div>
            <div className="recall-header-actions">
              <Lozenge appearance={ready ? "success" : "inprogress"}>{ready ? "Ready to close" : r.reopened ? "Open again" : "Open"}</Lozenge>
              <Button appearance="primary" isDisabled={!ready} isLoading={busy} onClick={close}>Close this recall</Button>
            </div>
          </div>
          {r.reopened && <p className="problem">This recall was closed, but Jira no longer confirms every request done, so it is open again. The record made when it closed stays under Records.</p>}
          {!ready && <p className="small">{holds.map((h) => h.says).join(" ")}</p>}
          {problem && <p className="problem">{problem}</p>}

          <Lines r={r} />
          <div className="notice">
            {r.action && <section><h3>What the maker asks for</h3><Clamp><Asks action={r.action} /></Clamp></section>}
            <section><h3>Why it was recalled</h3><Clamp>{r.reason}</Clamp></section>
          </div>

          <h3 className="tally">{count(mine.length, "unit")} to deal with{tally.length > 0 && <>: {tally.map(([n, words]) => `${n} ${words}`).join(", ")}{done.length + lost < mine.length ? `, ${mine.length - done.length - lost} open` : ""}</>}</h3>
          {alike(mine).map(([first, ...rest]) => rest.length === 0 ? <UnitRow key={first.unit.id} u={first} event={event} fda={r.fda} onDone={reload} /> : (
            <section key={first.unit.id} className="unit-group">
              <p><b>The same line answers for these {rest.length + 1} units.</b> {whole(why(first.answer, first.quote, first.unit.serial))}</p>
              <Evidence answer={first.answer} quote={first.quote} fda={r.fda} />
              {[first, ...rest].map((u) => <UnitRow key={u.unit.id} u={u} event={event} onDone={reload} shared />)}
            </section>
          ))}

          {clear.length > 0 && (
            <details className="clear">
              <summary>Clear: {count(clear.length, "unit")} of this model {clear.length === 1 ? "is" : "are"} not on the recall's list</summary>
              {clear.map((u) => <article key={u.unit.id} className="unit-row"><p><Unit unit={u.unit} /></p><Verdict answer="no" quote={u.quote} id={u.unit.serial} /></article>)}
            </details>
          )}
        </div>
      )}
    </>
  );
}
