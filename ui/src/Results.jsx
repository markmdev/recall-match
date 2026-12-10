import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useEffect, useState } from "react";
import { ANSWER } from "../../src/check/words.js";
import { first, fresh, now } from "./fresh.js";
import { call, useCall } from "./api.js";
import { Answer, Quote, RecallClass, Unit, Verdict, count, date } from "./parts.jsx";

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
          Last run {date(week.at)}. {week.lines === 0 ? "The FDA has posted no recall the app didn't already have." : `The FDA posted ${count(week.events, "recall")} (${count(week.lines, "product line")}) that the app didn't have yet.`}
          {week.named !== undefined && <>{week.lines > 0 && (week.named === 0 ? " None of them names a model you own." : ` ${week.named} of them name${week.named === 1 ? "s" : ""} a model you own.`)}{" "}{week.opened === 0 ? "No new task was needed." : `${count(week.opened, "new task")} opened.`}</>}
          {week.classed > 0 && ` The FDA also set the class (I, II or III) of ${count(week.classed, "recall line")} it had posted without one${week.moved ? `, and ${count(week.moved, "open task")} got the shorter Class I date` : ""}.`}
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

const DAY = 86400000;

function dueWords(due) {
  if (!due) return "";
  const days = Math.round((Date.parse(due + "T12:00:00") - Date.parse(new Date().toISOString().slice(0, 10) + "T12:00:00")) / DAY);
  const when = new Date(due + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `due ${when} · ${days > 1 ? `${days} days left` : days === 1 ? "1 day left" : days === 0 ? "today" : `${count(-days, "day")} late`}`;
}

const kind = (unit) => (unit.type || unit.model || "unit").split(",")[0].toLowerCase();

function Work({ recall, go }) {
  const [all, setAll] = useState(false);
  const first = recall.units[0];
  const shown = all ? recall.units : recall.units.slice(0, 4);
  return (
    <article className={"work class-" + (recall.class ?? "none")}>
      <div className="top">
        <RecallClass value={recall.class} />
        <button className="number" onClick={() => go("recall:" + recall.event)}>{recall.number}</button>
        <b>{first.unit.type || first.unit.model}</b>
        <span className="due">{dueWords(recall.due)}</span>
      </div>
      <p className="small">{first.unit.maker} {first.unit.model} · {recall.firm}</p>
      <ul className="units">
        {shown.map((u) => (
          <li key={u.unit.id}><b>{u.unit.where}</b><span>SN <code>{u.unit.serial}</code></span><span className="owner">{u.unit.owner}</span><Answer answer={u.answer} />{u.task?.key && <span className="key">{u.task.key}</span>}</li>
        ))}
      </ul>
      {recall.units.length > shown.length && <p><Button appearance="subtle" spacing="compact" onClick={() => setAll(true)}>Show all {recall.units.length}</Button></p>}
      <Quote quote={first.quote} />
      <p className="counts">{[[recall.yes, "on the list"], [recall.check, "to look at"], [recall.none, "no answer now"], [recall.no, "clear"]].filter(([n]) => n).map(([n, words]) => `${n} ${words}`).join(" · ")}</p>
    </article>
  );
}

function TheLine({ around }) {
  const at = around.line - around.from;
  return (
    <aside className="the-line">
      <h3>Your {kind(around.unit)} in {around.unit.where} is line {around.line.toLocaleString("en-US")} of a {around.lines.toLocaleString("en-US")}-line recall.</h3>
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

function Tested({ s }) {
  return (
    <div className="tested">
      <h3>How it was tested</h3>
      {s && <Sample s={s} />}
      <Fresh />
    </div>
  );
}

function Sample({ s }) {
  return (
    <>
      <h4>On this sample hospital</h4>
      <p>We placed <b>{sum(s.tally.yes)}</b> of the sample's units on recalls' lists. The check found <b>{s.tally.yes.yes}</b>{s.tally.yes.check ? <>, sent <b>{s.tally.yes.check}</b> to a person</> : null} and called <b>{s.tally.yes.no}</b> clear{s.tally.yes.waiting ? <>; <b>{s.tally.yes.waiting}</b> wait for a model's name</> : null}.</p>
      <p>We placed {sum(s.tally.no)} just off a list: {s.tally.no.no} came back clear{s.tally.no.check ? `, ${s.tally.no.check} went to a person` : ""}{s.tally.no.yes ? `, ${s.tally.no.yes} came back affected` : ""}{s.tally.no.waiting ? `, ${s.tally.no.waiting} wait for a model's name` : ""}.</p>
      <p>We placed {sum(s.tally.check)} where the recall's text can't decide a unit: {s.tally.check.check} went to a person{s.tally.check.yes ? `, ${s.tally.check.yes} came back affected` : ""}{s.tally.check.no ? `, ${s.tally.check.no} came back clear` : ""}{s.tally.check.waiting ? `, ${s.tally.check.waiting} wait for a model's name` : ""}.</p>
      {s.differ.length > 0 && (
        <details>
          <summary>Where the check and the sample differ ({s.differ.length})</summary>
          {s.differ.map((d) => (
            <article key={d.unit.id + d.recall} className="differ">
              <p><Unit unit={d.unit} /></p>
              <p className="small">We placed it as "{ANSWER[d.expect]}" ({d.how}). The check said "{ANSWER[d.got]}" from recall {d.recall}.</p>
              <Verdict answer={d.got} quote={d.quote} id={d.unit.serial} />
            </article>
          ))}
        </details>
      )}
    </>
  );
}

const WORST = { yesno: 0, noyes: 1, checkno: 2, checkyes: 3, yescheck: 4, nocheck: 5 };

const ROWS = [
  ["Units a recall names", "named", "all"],
  ["found", "named", "yes"],
  ["sent to a person", "named", "check"],
  ["missed", "named", "no", true],
  ["The same units, with no model name confirmed", "alone", "all"],
  ["found", "alone", "yes"],
  ["sent to a person", "alone", "check"],
  ["waiting for a person to confirm the name", "alone", "waiting"],
  ["missed", "alone", "no", true],
  ["Units no recall names", "unnamed", "all"],
  ["left alone", "unnamed", "no"],
  ["sent to a person", "unnamed", "check"],
  ["called affected", "unnamed", "yes", true],
  ["Units the recall's words leave to a person", "open", "all"],
  ["sent to a person", "open", "check"],
  ["called affected", "open", "yes"],
  ["cleared", "open", "no"],
  ["List rows that should reach their recall", "links", "all"],
  ["reached it by name", "links", "exact"],
  ["once a person confirmed the name", "links", "person"],
  ["never reached it", "links", "none", true],
  ["List rows that shouldn't", "strays", "all"],
  ["never reached it", "strays", "none"],
  ["offered to a person to confirm", "strays", "person"],
  ["reached it by name", "strays", "exact", true],
];

function linkWords(w) {
  if (w.link && w.linked === "none") return "The check never linked this row to the recall.";
  if (!w.link && w.linked === "exact") return "The check linked this row to the recall by name, though the recall doesn't name this model.";
  return null;
}

function Differ({ m, title }) {
  const differ = [...m.differ].sort((a, b) => WORST[a.expect + a.answer] - WORST[b.expect + b.answer]);
  if (differ.length === 0) return null;
  return (
    <details>
      <summary>{title} ({differ.length})</summary>
      {differ.map((w) => (
        <article key={w.recall + w.id} className="differ">
          <p><b>{w.maker} {w.model}</b> · <code>{w.id}</code> <small className="nowrap">{w.recall}</small></p>
          <p className="small">Labelled <Answer answer={w.expect} />, the check said <Answer answer={w.answer} /></p>
          {linkWords(w) && <p className="small">{linkWords(w)}</p>}
          <p className="small">{w.why}</p>
        </article>
      ))}
    </details>
  );
}

const shortDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" });

function Fresh() {
  return (
    <>
      <h4>On recalls nobody tuned it on</h4>
      <p className="small">Twice now: {count(fresh.recalls, "recall")} of the year drawn at random, units written the way a hospital's list writes them, each labelled from the recall's own words before the check ran. A dated column is the check's first run on its set, unchanged for it; "This build" is today's check on the {date(fresh.on)} set. Where a list writes a model's name differently from the FDA, the check waits for a person to confirm it under Model names: the first group counts each name answered as the labels say a person would, the second what the check answers before anyone has.</p>
      <p>Of <b>{fresh.named.all}</b> units a recall names, its first run found <b>{fresh.named.yes}</b>, sent <b>{fresh.named.check}</b> to a person and missed <b>{fresh.named.no}</b>. With no name confirmed, it found <b>{fresh.alone.yes}</b>, sent <b>{fresh.alone.check}</b> to a person, and <b>{fresh.alone.waiting}</b> waited for a name. Of <b>{fresh.unnamed.all}</b> units no recall names, it called <b>{fresh.unnamed.yes || "none"}</b> affected and sent <b>{fresh.unnamed.check}</b> to a person.</p>
      <p className="small">This build, on the same units, found <b>{now.named.yes}</b>, sent <b>{now.named.check}</b> to a person and missed <b>{now.named.no}</b>. It finds two fewer on purpose: an Alinity serial the recall lists only for “Software versions 3.6.1 and lower” and a Philips serial listed for “SW version R11.1 and R12.1” now go to a person, because an equipment list doesn't say which software a unit runs.</p>
      <table className="measures">
        <thead>
          <tr><th></th><th>{shortDate(fresh.on)}<small>first run</small></th><th>This build<small>{shortDate(fresh.on)} set</small></th><th>{shortDate(first.on)}<small>first run</small></th></tr>
        </thead>
        <tbody>
          {ROWS.map(([words, group, key, bad]) => (
            <tr key={group + key} className={key === "all" ? "group" : undefined}>
              <td>{words}</td>
              {[fresh, now, first].map((m) => <td key={m.on ?? "now"} className={bad && m[group][key] > 0 ? "bad" : undefined}>{m[group][key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <Differ m={fresh} title={`Where the check and the labels differ, ${date(fresh.on)}`} />
      <Differ m={now} title="Where this build and the labels differ, on the same units" />
      <Differ m={first} title={`Where the check and the labels differed, ${date(first.on)}`} />
    </>
  );
}

export function Results({ go }) {
  const [r, error, reload] = useCall("results");
  if (error) return <p className="problem">{error}</p>;
  if (!r) return <Spinner />;
  if (!r.setup) return <p>No equipment list is loaded yet.</p>;
  const { done, clear } = r.first;
  return (
    <section className="results">
      {r.recalls === 0 ? (
        <h2 className="headline">None of the {count(r.events, "recall")} names a model on your list{r.asked > 0 ? " as you write it" : ""}.</h2>
      ) : (
        <h2 className="headline">{count(r.found, "of your units is", "of your units are")} on a recall's list.{r.look > 0 && <><br />{count(r.look, "more needs", "more need")} a look.</>}</h2>
      )}
      <p className="lead">{count(r.events, "recall")} the FDA posted from {date(r.from)} to {date(r.to)}, each of your {count(r.units, "unit")} held against the regulator's own lines. The weekly check asks again as it posts new ones.</p>
      <p className="row">
        {r.tasks.open > 0 && <Button appearance="primary" onClick={() => router.open(`/jira/servicedesk/projects/${r.setup.project.key}/queues`)}>Open the {count(r.tasks.open, "task")} in {r.setup.project.key}</Button>}
        {r.recalls > 0 && <Button onClick={() => go("recalls")}>All {count(r.recalls, "recall")}</Button>}
      </p>
      {r.asked > 0 && <p className="note"><b>{count(r.asked, "model name")} on your list {r.asked === 1 ? "is" : "are"} written differently from the FDA's.</b> Their units aren't checked against that recall until you say. <Button appearance="subtle" spacing="compact" onClick={() => go("names")}>Confirm the names</Button></p>}
      <div className="first">
        <div className="column">
          {r.first.list.length > 0 && <h3>Do these first</h3>}
          {r.first.list.map((recall) => <Work key={recall.event} recall={recall} go={go} />)}
          {done > 0 && <p className="small">{count(done, "more recall is", "more recalls are")} done: every task on {done === 1 ? "it" : "them"} is closed.</p>}
          {clear > 0 && <p className="small">{count(clear, "more recall names", "more recalls name")} a model you own, and none of your units is on {clear === 1 ? "its list" : "their lists"}. <Button appearance="subtle" spacing="compact" onClick={() => go("recalls")}>See {clear === 1 ? "it" : "them"}</Button></p>}
        </div>
        <div className="column side">
          {r.first.around && <TheLine around={r.first.around} />}
          <Tested s={r.sample} />
          <Week week={r.week} ai={r.ai} onDone={reload} />
          <Graph graph={r.graph} />
        </div>
      </div>
    </section>
  );
}
