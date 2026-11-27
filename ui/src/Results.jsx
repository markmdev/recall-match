import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useEffect, useState } from "react";
import { ANSWER } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { Unit, Verdict, count, date } from "./parts.jsx";

const sum = (row) => row.yes + row.check + row.no + row.waiting;

/** The weekly check: what the last one brought, and a way to run it now. */
function Week({ week, ai, onDone }) {
  const [run, setRun] = useState(null);
  const busy = run && !run.done && !run.failed;
  useEffect(() => {
    if (!busy) return;
    const again = setInterval(async () => {
      const now = await call("run.status");
      setRun(now);
      if (now?.done) onDone();
    }, 1500);
    return () => clearInterval(again);
  }, [busy, onDone]);
  const start = async () => {
    setRun({ step: "Waiting to start" });
    const answer = await call("week.run").catch((error) => ({ problem: String(error?.message ?? error) }));
    if (answer.problem) setRun({ failed: answer.problem });
  };
  return (
    <div className="week">
      <h3>This week's check</h3>
      {week ? (
        <p>
          Last run {date(week.at)}. {week.lines === 0 ? "No new recall: the FDA has posted none that the app didn't already have." : `The FDA posted ${count(week.events, "recall")} (${count(week.lines, "product line")}) that the app didn't have yet.`}
          {week.named !== undefined && <>{week.lines > 0 && (week.named === 0 ? " None of them names a model you own." : ` ${week.named} of them name${week.named === 1 ? "s" : ""} a model you own.`)}{" "}{week.opened === 0 ? "No new task was needed." : `${count(week.opened, "new task")} opened.`}</>}
          {week.classed > 0 && ` The FDA also gave its class to ${count(week.classed, "recall line")} it had posted without one${week.moved ? `, and ${count(week.moved, "open task")} got the shorter Class I date` : ""}.`}
        </p>
      ) : <p>Once a week the app asks the FDA for the recalls it posted since, reads your list in Assets again, and opens a task for each unit a recall names. It hasn't run yet on this site.</p>}
      {week?.hard > 0 && (
        <p>
          {week.earlier ? count(week.hard, "product line the weekly checks brought", "product lines the weekly checks brought") : `${week.hard} of these product lines`} {week.hard === 1 ? "gives its" : "give their"} lots and serials in text the app's rules can't read.
          {week.read > 0 && ` Atlassian's AI read ${week.read === week.hard ? (week.hard === 1 ? "it" : "them all") : week.read}, and the app checked each serial it gave against the recall's text.`}
          {week.read < week.hard && ` ${week.read === 0 ? (week.hard === 1 ? "Its units" : "Their units") : `The units of the other ${week.hard - week.read === 1 ? "one" : week.hard - week.read}`} go to a person${ai.stopped ? `: the app has reached its limit of $${ai.limit} of AI for this site` : ai.ledger === "unreachable" ? ": the app couldn't check its AI budget, so it didn't use the AI" : ai.ledger ? ": the app's AI budget is used up for now" : ""}.`}
        </p>
      )}
      {ai.asked > 0 && <p className="small">AI used on this site so far: ${ai.usd.toFixed(2)} of the ${ai.limit} the app allows itself. The app's maker pays for it, not your site.</p>}
      <p className="row"><Button onClick={start} isLoading={Boolean(busy)}>Run this week's check now</Button>{busy && <span className="small">{run.step}</span>}{run?.failed && <span className="problem">{run.failed}</span>}</p>
    </div>
  );
}

/** Whether the recalls reach Atlassian's search and Rovo, and the one step an admin takes for it. */
function Graph({ graph }) {
  return (
    <div className="graph">
      <h3>Teamwork Graph</h3>
      {graph.connected && graph.recalls === 0 ? (
        <p>Connected. No recall names a model you own, so nothing is in it yet.</p>
      ) : graph.connected ? (
        <p>{count(graph.recalls, "recall")} that name{graph.recalls === 1 ? "s" : ""} a model you own {graph.recalls === 1 ? "is" : "are"} in the Teamwork Graph as {graph.recalls === 1 ? "a document" : "documents"}, each tied to its tasks. Atlassian's search and Rovo find them a few minutes after a check. A document holds the FDA's public record only: your units stay in Assets and your tasks in Jira.</p>
      ) : (
        <>
          <p><b>Not connected yet</b>, so Atlassian's search and Rovo can't see the recalls. An organisation admin connects it once: in Atlassian Administration open Connectors, press Add connector, choose Recall Match and press Connect. Only the FDA's public records go in.</p>
          <p className="row"><Button onClick={() => router.open("https://admin.atlassian.com")}>Open Atlassian Administration</Button></p>
        </>
      )}
    </div>
  );
}

/** What the check found, and beside it what the sample hospital was made to hold. */
export function Results({ go }) {
  const [r, error, reload] = useCall("results");
  if (error) return <p className="problem">{error}</p>;
  if (!r) return <Spinner />;
  if (!r.setup) return <p>No equipment list is loaded yet.</p>;
  const s = r.sample;
  return (
    <section className="results">
      <h2>{count(r.events, "recall")} ({count(r.lines, "product line")}) checked against {count(r.units, "unit")}</h2>
      <div className={s ? "pair" : "pair alone"}>
        <div className="column">
        <div className="found-box">
          <h3>What the check found</h3>
          {r.recalls === 0 ? (
            <p className="big">None of the {count(r.events, "recall")} names a model on your list{r.asked > 0 ? " as you write it" : ""}. The weekly check asks again as the FDA posts new ones.</p>
          ) : (
            <>
          <p className="big"><b>{r.found}</b> of your units {r.found === 1 ? "is" : "are"} on a recall's list.</p>
          <p className="big"><b>{r.look}</b> need{r.look === 1 ? "s" : ""} a look: the recall names the model, but its list can't decide the unit.</p>
          <p>{count(r.clear, "unit")} of a recalled model {r.clear === 1 ? "is" : "are"} clear: not on the recall's list.</p>
          <p>{count(r.recalls, "recall")} name a model you own. {count(r.tasks.open, "task")} {r.tasks.open === 1 ? "is" : "are"} open{r.tasks.closed ? `, ${r.tasks.closed} closed` : ""}.</p>
          <p className="row">
            <Button appearance="primary" onClick={() => router.open(`/jira/servicedesk/projects/${r.setup.project.key}/queues`)}>Open the tasks in {r.setup.project.key}</Button>
            <Button onClick={() => go("recalls")}>The recalls</Button>
          </p>
            </>
          )}
          {r.asked > 0 && <p className="note">{count(r.asked, "model name")} on your list {r.asked === 1 ? "is" : "are"} written differently from the FDA's. Their units wait for your answer. <Button appearance="subtle" onClick={() => go("names")}>Confirm the names</Button></p>}
        </div>
        <Week week={r.week} ai={r.ai} onDone={reload} />
        <Graph graph={r.graph} />
        </div>
        {s && (
          <div className="sample-box">
            <h3>What we put in this sample hospital</h3>
            <p className="big">We placed <b>{sum(s.tally.yes)}</b> units on recalls' lists. The check found <b>{s.tally.yes.yes}</b>{s.tally.yes.check ? <>, sent <b>{s.tally.yes.check}</b> to a person</> : null}{s.tally.yes.waiting ? <>, and <b>{s.tally.yes.waiting}</b> wait for a model's name</> : null}, and called <b>{s.tally.yes.no}</b> clear.</p>
            <p>We placed {sum(s.tally.no)} just off a list: {s.tally.no.no} came back clear{s.tally.no.check ? `, ${s.tally.no.check} went to a person` : ""}{s.tally.no.yes ? `, ${s.tally.no.yes} came back affected` : ""}{s.tally.no.waiting ? `, ${s.tally.no.waiting} wait for a model's name` : ""}.</p>
            <p>We placed {sum(s.tally.check)} where the recall's text can't decide a unit: {s.tally.check.check} went to a person{s.tally.check.yes ? `, ${s.tally.check.yes} came back affected` : ""}{s.tally.check.no ? `, ${s.tally.check.no} came back clear` : ""}{s.tally.check.waiting ? `, ${s.tally.check.waiting} wait for a model's name` : ""}.</p>
            {s.differ.length > 0 && <h4 className="plain">Where the check and the sample differ</h4>}
            {s.differ.map((d) => (
              <article key={d.unit.id + d.recall} className="differ">
                <p><Unit unit={d.unit} /></p>
                <p className="small">We placed it as "{ANSWER[d.expect]}" ({d.how}). The check said "{ANSWER[d.got]}" from recall {d.recall}: it won't call a unit affected or clear from a rule it can't work out for certain, so it asks a person.</p>
                <Verdict answer={d.got} quote={d.quote} id={d.unit.serial} />
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
