import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useEffect, useState } from "react";
import { AccuracyLine } from "./Accuracy.jsx";
import { call, useCall } from "./api.js";
import { Own } from "./Own.jsx";
import { count, date } from "./parts.jsx";

const STEPS = [["list", "Making an equipment list in Assets"], ["project", "Making a service space for the requests"], ["start", "Starting the check"]];

const SAMPLE_GOES = "This deletes the sample's equipment list in Assets and its service space, with every request in it, and takes its recalls out of the Teamwork Graph. The records of recalls closed on the sample stay under Records, labelled Sample hospital.";

const POLICY = "https://github.com/markmdev/recall-match/blob/main/PRIVACY.md";

function Reading({ week, ai }) {
  const due = week.mine ?? week.hard, others = week.hard - due;
  const why = ai.stopped ? `: this site has reached its $${ai.limit} limit for AI reading` : ai.ledger === "unreachable" ? ": the AI budget couldn't be checked, so no AI was used" : ai.ledger ? ": the AI budget is used up for now" : "";
  return (
    <p>
      {week.earlier ? count(week.hard, "product line the weekly checks brought", "product lines the weekly checks brought") : `${week.hard} of these product lines`} {week.hard === 1 ? "gives its" : "give their"} lots and serials in free text.
      {week.mine !== undefined && (due === 0 ? ` None of them names a model on your list, so no AI was used on ${week.hard === 1 ? "it" : "them"}.` : ` ${due === week.hard ? (due === 1 ? "It names" : "They all name") : `${due} of them name${due === 1 ? "s" : ""}`} a model on your list${others ? `, so the AI was offered only ${due === 1 ? "that one" : "those"}` : ""}.`)}
      {week.read > 0 && ` Atlassian's AI read ${week.read === due ? (due === 1 ? "it" : "them all") : week.read}, and each serial it gave was checked against the recall's text.`}
      {week.read < due && ` ${week.read === 0 ? (due === 1 ? "Its units" : "Their units") : `The units of the other ${due - week.read === 1 ? "one" : due - week.read}`} go to a person${why}.`}
    </p>
  );
}

function Week({ held, week, ai, error }) {
  return (
    <div className="week">
      <h3>Weekly FDA check</h3>
      <p>Once a week the app asks openFDA for new device recalls, reads your list in Assets again, and opens a request for each unit a recall names.</p>
      <p className="small">It holds {count(held.events, "FDA device recall")} ({count(held.lines, "product line")}), posted {date(held.earliest)} to {date(held.latest)}, and last asked openFDA on {date(held.to)}. The FDA posts a recall days to weeks after it starts.</p>
      {error && <p className="problem" role="alert">How the last check went couldn't be read: {error}</p>}
      {week && (
        <p>
          Last run {date(week.at)}. {week.lines === 0 ? "The FDA had posted no new recall." : `The FDA had posted ${count(week.events, "new recall")} (${count(week.lines, "product line")}).`}
          {week.named !== undefined && <>{week.lines > 0 && (week.named === 0 ? " None of them names a model you own." : ` ${week.named} of them name${week.named === 1 ? "s" : ""} a model you own.`)}{" "}{week.opened === 0 ? "No new request was needed." : `${count(week.opened, "new request")} opened.`}</>}
          {week.refused > 0 && <span className="problem"> Jira refused to open {count(week.refused, "request")}; the next check asks again.</span>}
          {week.classed > 0 && ` The FDA also set the class (I, II or III) of ${count(week.classed, "recall line")} it had posted without one${week.moved ? `, and ${count(week.moved, "open request")} got the shorter Class I date` : ""}.`}
        </p>
      )}
      {week?.hard > 0 && <Reading week={week} ai={ai} />}
      {ai?.asked > 0 && <p className="small">AI reading used on this site so far: ${ai.usd.toFixed(2)} of a ${ai.limit} limit.</p>}
    </div>
  );
}

const HOW_TO_CONNECT = "An organization admin connects it once: in Atlassian Administration, open Connectors, press Add connector, choose Recall Match and press Connect. Only the FDA's public records go in, with no link to your requests.";

function Graph({ graph, loading, error }) {
  const found = graph?.probe?.index === "INDEXED";
  return (
    <div className="graph">
      <h3>Teamwork Graph</h3>
      {loading ? <Spinner size="small" /> : error ? (
        <p className="problem" role="alert">Whether it's connected couldn't be read: {error}</p>
      ) : !graph ? (
        <p>Once it's connected, Atlassian search can find each recall that names a model you own. {HOW_TO_CONNECT}</p>
      ) : graph.connected && graph.accepted + graph.waiting + graph.refused.length === 0 ? (
        <p>Connected. No recall names a model you own, so nothing is in it yet.</p>
      ) : graph.connected ? (
        <>
          <p>Atlassian accepted {count(graph.accepted, "recall document")}. Each holds only the FDA's public record of a recall that names a model you own, and none is linked to your requests: your units stay in Assets and your requests in Jira.</p>
          {graph.probe && (
            <p className="small">
              {found
                ? <>Atlassian's search has indexed {graph.probe.number}'s document, looked up on {date(graph.probe.at)}. Each document is indexed on its own, so the others may take a few minutes more.</>
                : graph.probe.stored && graph.probe.index === "UNKNOWN"
                ? <>Atlassian holds {graph.probe.number}'s document, but didn't say whether its search has indexed it (looked up {date(graph.probe.at)}). This page asks again when you open it.</>
                : graph.probe.stored
                ? <>Atlassian holds {graph.probe.number}'s document, and its search hasn't indexed it yet (looked up {date(graph.probe.at)}). That usually takes a few minutes; this page asks again when you open it.</>
                : <>Atlassian hasn't confirmed it holds {graph.probe.number}'s document: it couldn't be found on {date(graph.probe.at)}. This page asks again when you open it.</>}
            </p>
          )}
          {graph.refused.length > 0 && <p className="problem">Atlassian turned away {count(graph.refused.length, "document")}: {graph.refused.slice(0, 3).map((r) => `${r.number} (${r.why})`).join(", ")}{graph.refused.length > 3 ? " …" : ""}. The next check sends {graph.refused.length === 1 ? "it" : "them"} again.</p>}
          {graph.waiting > 0 && <p className="small">{count(graph.waiting, "more document")} will be sent again on the next check: Atlassian's answer on {graph.waiting === 1 ? "it" : "them"} isn't known.</p>}
        </>
      ) : (
        <>
          <p><b>Not connected yet</b>, so Atlassian search can't find the recalls. {HOW_TO_CONNECT}</p>
          <p className="row"><Button onClick={() => router.open("https://admin.atlassian.com")}>Open Atlassian Administration</Button></p>
        </>
      )}
    </div>
  );
}

function Privacy() {
  return (
    <div className="privacy">
      <h3>Privacy</h3>
      <details className="small">
        <summary>What leaves your site</summary>
        <ul>
          <li>openFDA (api.fda.gov) gets a range of dates, once a week. Nothing of yours.</li>
          <li>For a new recall that gives its lots in free text, and only when its model is on your list, Atlassian's hosted AI gets the FDA's public text, and a spending ledger the developer runs on Cloudflare gets the recall's number and what the reading costs.</li>
          <li>The Teamwork Graph, once an organization admin connects it, holds the public FDA record of each recall that names a model on your list, with no link to your requests.</li>
          <li>An outside AI client a site admin allows under Connected apps gets, for a Jira admin using it, units, wards, serials and requests; for anyone else, only the public recalls.</li>
        </ul>
      </details>
      <p className="small"><a href={POLICY} onClick={(e) => { e.preventDefault(); router.open(POLICY); }}>Read the privacy policy</a></p>
    </div>
  );
}

// WHY: the recalls held and the last check's result come from one answer where there is one, so the date openFDA was
// last asked and the last run's date can't disagree.
function Sections({ home, r, loading, error }) {
  return (
    <div className="setup-grid">
      <Week held={r?.setup ? r : home} week={r?.week} ai={r?.ai} error={error} />
      {home.admin && <Graph graph={r?.graph} loading={loading} error={error} />}
      <Privacy />
    </div>
  );
}

function LoadedSections({ home }) {
  const [r, error] = useCall("results");
  return <Sections home={home} r={r} loading={!r && !error} error={error} />;
}

export function Start({ home, reload, go }) {
  const [step, setStep] = useState(null);
  const [problem, setProblem] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [sure, setSure] = useState(false);
  const [own, setOwn] = useState(false);
  const [swap, setSwap] = useState(false);
  const run = home.run, ready = home.setup?.ready, sample = home.setup?.sample, loading = Boolean(run) && !ready && !run.done && !run.failed, working = step !== null || loading;

  useEffect(() => {
    if (!loading) return;
    const again = setInterval(reload, 1500);
    return () => clearInterval(again);
  }, [loading, reload]);

  const load = async () => {
    setProblem(null);
    for (const [name] of STEPS) {
      setStep(name);
      // WHY: Jira can take longer to make a project than a call may last. The project is made all the same, and asking again finds it.
      let answer;
      for (let tries = 0; tries < 3 && !answer; tries++) answer = await call("sample.step", { step: name }).catch((error) => (tries === 2 ? { problem: String(error?.message ?? error) } : null));
      if (answer.problem) { setProblem(answer.problem); setStep(null); return; }
    }
    await reload();
    setStep(null);
  };
  const remove = async () => {
    setRemoving(true);
    const answer = await call("setup.remove").catch((error) => ({ problem: String(error?.message ?? error) }));
    setProblem(answer.problem ?? null);
    await reload();
    setRemoving(false);
    setSure(false);
  };

  return (
    <section className="start">
      {ready ? (
        <div className="setup-hero">
          <h2>Setup</h2>
          {sample
            ? <p><b>The sample hospital is loaded.</b> {count(home.setup.units, "unit")} are in Assets, and the requests are in the service space {home.setup.project.name}.</p>
            : <p><b>Your list "{home.setup.name}" is checked.</b> It has {count(home.setup.units, "unit")}, and the requests go to the service space {home.setup.project.name}.</p>}
          {home.run?.result?.refused > 0 && <p className="problem">The last check finished, but Jira refused to open {count(home.run.result.refused, "request")}: {home.run.result.why} Those units show under their recall without a request, and the next check asks Jira again.</p>}
          {swap ? (
            <>
              <p className="lead small">Your own list takes the sample hospital's place, so the sample goes first. {SAMPLE_GOES}</p>
              <div className="setup-actions"><Button appearance="danger" onClick={async () => { await remove(); setSwap(false); setOwn(true); }} isLoading={removing}>Delete the sample and go on</Button><Button onClick={() => setSwap(false)}>Keep the sample</Button></div>
            </>
          ) : sure ? (
            <>
              <p className="lead small">{sample ? SAMPLE_GOES : "The app stops checking this list. The records of closed recalls stay under Records, and your list in Assets and the requests in Jira stay as they are. Check the same list again, and each unit picks up its request, with what was done, and your answers under Model names come back."}</p>
              <div className="setup-actions"><Button appearance={sample ? "danger" : "primary"} onClick={remove} isLoading={removing}>{sample ? "Delete both" : "Stop checking it"}</Button><Button onClick={() => setSure(false)}>{sample ? "Keep them" : "Go on checking it"}</Button></div>
            </>
          ) : (
            <div className="setup-actions">
              <Button appearance="primary" onClick={() => go("recalls")}>See recalls</Button>
              {sample && <Button onClick={() => setSwap(true)}>Check your own list instead</Button>}
              <Button appearance="subtle" onClick={() => setSure(true)}>{sample ? "Remove the sample hospital" : "Stop checking this list"}</Button>
            </div>
          )}
        </div>
      ) : (
        <div className="setup-hero">
          <h2 className="claim">Recall Match checks the FDA's device recalls against your hospital's equipment list in Jira Service Management, down to the serial number.</h2>
          <p className="lead">It opens a service desk request for each unit a recall's list names, with the recall's own words, and routes unclear matches to a person for review.</p>
          {!home.admin ? (
            <>
              {home.setup?.hidden
                ? <p><b>Recall Match checks an equipment list on this site.</b> Only Jira admins see its units, recalls and records. Check a serial is open to everyone.</p>
                : <p><b>No equipment list is checked on this site yet.</b> A Jira admin chooses the list. Check a serial is open to everyone.</p>}
              <div className="setup-actions"><Button appearance="primary" onClick={() => go("catch")}>Check a serial</Button></div>
            </>
          ) : working ? (
            <ol className="steps">
              {(step || run?.kind === "load") && STEPS.map(([name, title], n) => {
                const at = step ? STEPS.findIndex(([s]) => s === step) : STEPS.length;
                return <li key={name} className={n < at ? "done" : n === at ? "now" : ""}>{n === at && <Spinner size="small" />} {title}</li>;
              })}
              {!step && <li className="now"><Spinner size="small" /> {run.step}</li>}
            </ol>
          ) : own ? (
            <Own onDone={async () => { await reload(); setOwn(false); }} onCancel={() => setOwn(false)} />
          ) : (
            <>
              <div className="setup-actions">
                <Button appearance="primary" onClick={() => setOwn(true)}>Check your own list</Button>
                <Button onClick={() => go("catch")}>Check a serial</Button>
                <Button appearance="subtle" onClick={load}>Load a sample hospital</Button>
              </div>
              <p className="small">No list in Assets yet? The sample hospital is a 411-unit example list, removed with one click. A list needs a Jira admin, and Jira Service Management with Assets.</p>
            </>
          )}
        </div>
      )}
      {!ready && run?.failed && <p className="problem">The check stopped: {run.failed} <Button onClick={remove} isLoading={removing}>Remove what was made and start again</Button></p>}
      {problem && <p className="problem">{problem}</p>}
      {!ready && <AccuracyLine go={go} />}
      {ready ? <LoadedSections home={home} /> : <Sections home={home} />}
    </section>
  );
}
