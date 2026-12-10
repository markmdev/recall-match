import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useState } from "react";
import { OUTCOMES } from "../../src/app/outcomes.js";
import { ANSWER, NO_LINE } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { Answer, RecallClass, Unit, Verdict, count, date } from "./parts.jsx";

/** A Not affected row's line marks what the list does name, never the unit: it is labelled so, and not marked as a match. */
const NEAR = { nearest: "Nearest on the list", outside: "The range on the list", list: "The list starts", missing: "The list" };

const SHORT = { removed: "removed from use", corrected: "corrected", returned: "returned", clear: "found clear", missing: "not found" };

function Close({ row, event, onDone }) {
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const close = async () => {
    setBusy(true);
    const answer = await call("task.close", { unit: row.unit.id, event, outcome, note }).catch((error) => ({ problem: String(error?.message ?? error) }));
    setBusy(false);
    if (answer.problem) setProblem(answer.problem); else onDone(answer);
  };
  return (
    <div className="close">
      <select value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="What was done with the unit">
        <option value="">What was done?</option>
        {Object.entries(OUTCOMES).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
      </select>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for the record (optional)" />
      <Button onClick={close} isDisabled={!outcome} isLoading={busy}>Close the task</Button>
      {problem && <span className="problem">{problem}</span>}
    </div>
  );
}

/** The record an inspector asks for: each unit, what was done, by whom and when, with the recall's line. */
export function Record({ r }) {
  return (
    <div className="record">
      <p className="row noprint"><Button onClick={() => window.print()}>Print the record</Button></p>
      <h3>Recall record: {r.lines.map((l) => l.number).join(", ")}</h3>
      <p>{r.firm.replace(/\.$/, "")}. {r.lines.map((l) => l.product).join(" ")}</p>
      <p>{r.class ? `Class ${r.class}` : "Not classed yet"}, posted by the FDA on {date(r.posted)}. Closed here on {date(r.closed.closed_at)} by {r.closed.closed_by}.</p>
      <table>
        <thead><tr><th>Unit</th><th>The check's answer</th><th>The recall's line</th><th>What was done</th><th>By, on</th></tr></thead>
        <tbody>
          {r.units.map((u) => (
            <tr key={u.unit.id}>
              <td>{u.unit.tag}<br />{u.unit.type}, {u.unit.where}<br />SN {u.unit.serial}</td>
              <td><Answer answer={u.answer} /></td>
              <td className="line">{u.quote ? <>{NEAR[u.quote.kind] && <span className="near-label">{NEAR[u.quote.kind]}</span>}{u.quote.text.slice(0, u.quote.from)}<mark className={NEAR[u.quote.kind] ? "near" : undefined}>{u.quote.text.slice(u.quote.from, u.quote.to)}</mark>{u.quote.text.slice(u.quote.to)}</> : NO_LINE[u.answer] ?? "The list doesn't name this serial."}</td>
              <td>{u.task ? <>{OUTCOMES[u.task.outcome]}{u.task.note && <><br />{u.task.note}</>}<br />{u.task.key}</> : "Nothing to do: not on the recall's list"}</td>
              <td>{u.task ? <>{u.task.by}<br />{date(u.task.at)}</> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One recall: its units, each with its answer, the recall's line and its task, and the close with its record. */
export function RecallPage({ event, go }) {
  const [loaded, error] = useCall("recall.page", { event });
  const [changed, setChanged] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const r = changed ?? loaded;
  if (error) return <p className="problem">{error}</p>;
  if (r === undefined) return <Spinner />;
  if (!r) return <p>None of your units is of a model this recall names.</p>;
  const mine = r.units.filter((u) => u.answer !== "no" || u.task), clear = r.units.filter((u) => u.answer === "no" && !u.task);
  const done = mine.filter((u) => u.task?.outcome), tally = Object.keys(SHORT).map((o) => [done.filter((u) => u.task.outcome === o).length, SHORT[o]]).filter(([n]) => n);
  const close = async () => {
    setBusy(true);
    const answer = await call("recall.close", { event }).catch((e) => ({ problem: String(e?.message ?? e) }));
    setBusy(false);
    if (answer.problem) setProblem(answer.problem); else setChanged(answer);
  };
  return (
    <section className="recall-page">
      <p className="noprint"><Button appearance="subtle" onClick={() => go("recalls")}>← All recalls</Button></p>
      <div className="noprint">
        <h2>{r.lines.map((l) => l.number).join(", ")} <RecallClass value={r.class} /></h2>
        <p className="firm">{r.firm} · posted {date(r.posted)} · <a href={r.fda} onClick={(e) => { e.preventDefault(); router.open(r.fda); }}>the FDA's page</a></p>
        {r.lines.length === 1 ? <p className="product">{r.product}</p> : <ul className="lines">{r.lines.map((l) => <li key={l.number}><b>{l.number}</b> {l.product}</li>)}</ul>}
        <p><b>Why: </b>{r.reason}</p>
        {r.action && <details><summary>What the maker asks for</summary><p>{r.action}</p></details>}

        <h3 className="tally">{count(mine.length, "unit")} to deal with{tally.length > 0 && <>: {tally.map(([n, words]) => `${n} ${words}`).join(", ")}{done.length < mine.length ? `, ${mine.length - done.length} open` : ""}</>}</h3>
        {mine.map((u) => (
          <article key={u.unit.id} className="unit-row">
            <p><Unit unit={u.unit} /></p>
            <Verdict answer={u.answer} quote={u.quote} id={u.unit.serial} />
            {u.task && !u.task.outcome && u.task.answer && u.task.answer !== u.answer && <p className="small later">Opened under an earlier answer: {ANSWER[u.task.answer]}. {NO_LINE[u.answer] ? "Its Jira request keeps that answer." : "Its Jira request keeps that answer and stays open until someone says what was done."}</p>}
            {u.task && (
              <div className="task">
                <a href={"/browse/" + u.task.key} onClick={(e) => { e.preventDefault(); router.open("/browse/" + u.task.key); }}>{u.task.key}</a>
                {u.task.outcome
                  ? <span><b>{OUTCOMES[u.task.outcome]}</b>{u.task.note && <> · {u.task.note}</>} · {u.task.by}, {date(u.task.at)}</span>
                  : <><span>due {date(u.task.due)}{u.task.doneInJira ? " · done in Jira: say what was done" : ""}</span><Close row={u} event={event} onDone={setChanged} /></>}
              </div>
            )}
          </article>
        ))}

        {clear.length > 0 && (
          <details className="clear">
            <summary>Clear: {count(clear.length, "unit")} of this model {clear.length === 1 ? "is" : "are"} not on the recall's list</summary>
            {clear.map((u) => <article key={u.unit.id} className="unit-row"><p><Unit unit={u.unit} /></p><Verdict answer="no" quote={u.quote} id={u.unit.serial} /></article>)}
          </details>
        )}

        {!r.closed && (
          <p className="row closing">
            <Button appearance="primary" isDisabled={done.length < mine.length} isLoading={busy} onClick={close}>Close this recall</Button>
            <span className="small">{done.length < mine.length ? "It closes when every unit has an answer." : "Every unit has an answer. Closing makes the record."}</span>
            {problem && <span className="problem">{problem}</span>}
          </p>
        )}
      </div>
      {r.closed && <Record r={r} />}
    </section>
  );
}
