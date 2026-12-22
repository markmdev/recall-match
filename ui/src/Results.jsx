import Button from "@atlaskit/button/new";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useCallback, useEffect, useState } from "react";
import { call, useCall } from "./api.js";
import { Recalls } from "./Recalls.jsx";
import { count, date } from "./parts.jsx";

const kind = (unit) => (unit.type || unit.model || "unit").split(",")[0].toLowerCase();

function brought(week) {
  if (week.lines === 0) return "No new FDA recalls since the last check.";
  const named = week.named === undefined ? "" : week.named === 0 ? " None names a model you own." : ` ${week.named} of them name${week.named === 1 ? "s" : ""} a model you own.`;
  return `${count(week.events, "new FDA recall")}.${named}${week.opened > 0 ? ` ${count(week.opened, "new request")} opened.` : ""}`;
}

function Checked({ events, to, checked, week, onDone }) {
  const [run, setRun] = useState(null);
  const busy = Boolean(run) && !run.done && !run.failed;
  // WHY: until "week.run" answers, "run.status" still holds the last finished run, which would read as this one done.
  const polling = busy && !run.asking;
  useEffect(() => {
    if (!polling) return;
    let live = true;
    const again = setInterval(async () => {
      const now = await call("run.status").catch((error) => ({ problem: String(error?.message ?? error) }));
      if (!live) return;
      // WHY: only the weekly check's own end is reported as its end. Another job can start between two looks at the status.
      const other = Boolean(now) && !now.problem && now.kind !== "week";
      setRun(now?.problem ? { failed: now.problem } : other ? { failed: "Another check took its place before this page saw the weekly check finish. \"Checked\" shows when a check last finished." } : now);
      if (now?.done || other) onDone();
    }, 1500);
    return () => { live = false; clearInterval(again); };
  }, [polling, onDone]);
  const start = async () => {
    setRun({ asking: true, step: "Starting" });
    const answer = await call("week.run").catch((error) => ({ problem: String(error?.message ?? error) }));
    setRun(answer.problem ? { failed: answer.problem } : { step: "Waiting to start" });
  };
  return (
    <div className="status-strip">
      <span>{checked && <>Checked <b>{date(checked)}</b> · </>}<b>{events.toLocaleString("en-US")}</b> FDA {events === 1 ? "recall" : "recalls"} through {date(to)}</span>
      <Button onClick={start} isLoading={busy}>Run check now</Button>
      <span className={run?.failed ? "problem" : "small"} role="status">{busy ? run.step : run?.failed ? run.failed : !run?.done ? "" : week?.at >= run.started ? brought(week) : "Done."}</span>
    </div>
  );
}

function Pending({ r, go }) {
  const title = [r.asked > 0 && `${count(r.waiting, "unit waits", "units wait")} on a model name.`, r.unchecked > 0 && `${r.asked > 0 ? r.unchecked : count(r.unchecked, "unit")} ${r.unchecked === 1 ? "wasn't" : "weren't"} checked.`].filter(Boolean).join(" ");
  return (
    <div className="pending-alert">
      <SectionMessage appearance="warning" title={title}>
        {r.asked > 0 && <p>A Jira admin confirms the {count(r.asked, "model name")} your list writes differently from a recall's.</p>}
        {r.unchecked > 0 && <p>Model names too short to look for are skipped. Write them in full in Assets.</p>}
        <p className="row">
          {r.asked > 0 && <Button appearance="primary" onClick={() => go("names")}>Confirm model names</Button>}
          {r.unchecked > 0 && <Button onClick={() => go("names:unchecked")}>See unchecked units</Button>}
        </p>
      </SectionMessage>
    </div>
  );
}

function TheLine({ around }) {
  const at = around.line - around.from;
  return (
    <aside className="the-line">
      <h3>Your {kind(around.unit)} in {around.unit.where} is line {around.line.toLocaleString("en-US")} of a <span className="whole">{around.lines.toLocaleString("en-US")}-line</span> recall.</h3>
      <div className="text">
        <p className="head"><span>FDA recall {around.recall} · its own text</span><span>{count(around.lines, "line")}</span></p>
        <div className="body">
          <ol>
            {around.text.map((t, n) => <li key={n} className={n === at ? "hit" : ""}><span>{(around.from + n).toLocaleString("en-US")}</span><code>{t}</code>{n === at && <em>your unit · {around.unit.where}</em>}</li>)}
          </ol>
          <i className="track" aria-hidden="true"><b style={{ top: `${(100 * around.line) / around.lines}%` }} /></i>
        </div>
      </div>
    </aside>
  );
}

function Rovo({ graph, go }) {
  return (
    <div className="rovo-bar">
      <p><b>Ask Rovo:</b> <q>Which of our units are under a Class I recall?</q> In Rovo, pick the Recall Match agent.</p>
      <div className="rovo-state">
        {!graph.connected
          ? <><span>Teamwork Graph isn't connected yet.</span><Button onClick={() => go("setup")}>Connect in Setup</Button></>
          : graph.refused.length > 0
          ? <><span className="problem">Teamwork Graph turned away {count(graph.refused.length, "recall")}.</span><Button onClick={() => go("setup")}>See in Setup</Button></>
          : <span>{graph.accepted > 0 ? `Teamwork Graph has ${count(graph.accepted, "of these recalls", "of these recalls")}.` : "Teamwork Graph is connected."}</span>}
      </div>
    </div>
  );
}

export function Results({ go, reloadHome, back }) {
  const [r, error, reload] = useCall("results");
  const [recalls, recallsError, reloadRecalls] = useCall("recalls.mine");
  const refresh = useCallback(() => { reload(); reloadRecalls(); reloadHome(); }, [reload, reloadRecalls, reloadHome]);
  if (error) return <p className="problem">{error}</p>;
  if (!r) return <Spinner />;
  if (!r.setup) return <p className="row">No equipment list is loaded yet. <Button appearance="primary" onClick={() => go("setup")}>Go to Setup</Button></p>;
  // WHY: the queue is the recalls the app holds work for, which outlast the answers: a unit gone from the list leaves its recall's request behind.
  if (!recalls && !recallsError) return <Spinner />;
  const work = new Map(r.first.list.map((recall) => [recall.event, recall.due])), queued = recalls?.length ?? 0;
  const shared = (recalls ?? []).reduce((n, recall) => n + recall.yes + recall.check, 0) > r.found + r.look;
  return (
    <section className="results">
      <div className="row results-head">
        {r.recalls > 0 ? (
          <h2 className="headline">{count(r.found, "of your units is", "of your units are")} on a recall's list.{r.look > 0 && <><br />{count(r.look, "more needs", "more need")} a look.</>}</h2>
        ) : queued > 0 ? (
          <h2 className="headline">No unit on your list is on a recall's list now.<br />{count(queued, "recall still has", "recalls still have")} requests from an earlier check.</h2>
        ) : !recallsError && (
          <h2 className="headline">None of the {count(r.events, "recall")} names a model on your list{r.asked > 0 ? " as you write it" : ""}.</h2>
        )}
        {r.tasks.open > 0 && <Button appearance="primary" onClick={() => router.open(`/jira/servicedesk/projects/${r.setup.project.key}/queues`)}>View {count(r.tasks.open, "open request")}</Button>}
      </div>
      <Checked events={r.events} to={r.to} checked={r.checked} week={r.week} onDone={refresh} />
      {r.jiraDown && <div className="pending-alert"><SectionMessage appearance="error" title="Jira didn't answer"><p>The app can't confirm which closed requests are still done there. Open this page again in a moment.</p></SectionMessage></div>}
      {r.noRequest > 0 && <div className="pending-alert"><SectionMessage appearance="error" title={`${count(r.noRequest, "unit has", "units have")} no request in Jira`}><p>Jira refused to open {r.noRequest === 1 ? "it" : "them"}{r.week?.refused ? " on the last weekly check" : ""}, and {r.noRequest === 1 ? "its recall" : "their recalls"} can't be closed until {r.noRequest === 1 ? "it has" : "they have"} one. Run check now asks Jira again.</p></SectionMessage></div>}
      {(r.asked > 0 || r.unchecked > 0) && <Pending r={r} go={go} />}
      {(recallsError || queued > 0) && (
        <div className="queue-grid">
          <div className="queue">
            {recallsError ? <p className="problem">The list of recalls couldn't be read: {recallsError}</p> : (
              <>
                <h3>{r.recalls > 0 ? `${count(queued, "recall names", "recalls name")} a model you own` : count(queued, "recall with requests", "recalls with requests")}</h3>
                {shared && <p className="small">Some units are on more than one recall.</p>}
                <Recalls recalls={recalls} work={work} go={go} back={back} />
              </>
            )}
          </div>
          {r.first.around && <TheLine around={r.first.around} />}
        </div>
      )}
      <Rovo graph={r.graph} go={go} />
    </section>
  );
}
