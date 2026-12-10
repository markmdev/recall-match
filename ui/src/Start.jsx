import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useEffect, useState } from "react";
import { call } from "./api.js";
import { first, fresh, now } from "./fresh.js";
import { Own } from "./Own.jsx";
import { count, date } from "./parts.jsx";

const STEPS = [["list", "Making an equipment list in Assets"], ["project", "Making a service space for the tasks"], ["start", "Starting the check"]];

/** The two ways in, and the sample hospital as it loads. */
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
      // Jira can take longer to make a project than a call may last. The project is made all the same, and asking
      // again finds it.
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
      <h2 className="claim">Recall Match holds each FDA device recall against your hospital's equipment list in Jira Service Management, down to the serial number.</h2>
      <p className="lead">It opens a service desk task for each unit it finds, with the recall's own words, and asks a person wherever the recall's list can't decide.</p>
      <p className="measured">Measured {date(fresh.on)} on {fresh.recalls} equipment recalls drawn at random from the past year ({count(fresh.units, "unit")}, written the way a hospital's list holds them), on its first run: of {fresh.named.all} units the recalls named, it found {fresh.named.yes}, sent {fresh.named.check} to a person and missed {fresh.named.no}; {fresh.named.yes - fresh.alone.yes} of the {fresh.named.yes} were found only once a person confirmed a model name. Of {fresh.unnamed.all} units the recalls didn't name, it called {fresh.unnamed.yes || "none"} affected and sent {fresh.unnamed.check} to a person. Of {fresh.open.all} units whose recall's words leave them to a person, it sent {fresh.open.check} to a person, called {fresh.open.yes} affected and cleared {fresh.open.no}. <span className="before">This build, on the same units: found {now.named.yes}, sent {now.named.check} to a person, missed {now.named.no}; called {now.unnamed.yes || "none"} of the {now.unnamed.all} affected. The first such measure, {date(first.on)}: it found {first.named.yes} of {first.named.all}, sent {first.named.check} to a person and missed {first.named.no}; it called {first.unnamed.yes || "none"} of {first.unnamed.all} affected and sent {first.unnamed.check} to a person.</span></p>
      <p className="small">{count(home.events, "FDA device recall")} ({count(home.lines, "product line")}) posted from {date(home.from)} to {date(home.to)} are read and ready.</p>

      {ready ? (
        <div className="loaded">
          {sample
            ? <p><b>The sample hospital is loaded.</b> {count(home.setup.units, "unit")} are in Assets, and the tasks are in the service space {home.setup.project.name}.</p>
            : <p><b>Your list "{home.setup.name}" is checked.</b> It has {count(home.setup.units, "unit")}, and the tasks go to the service space {home.setup.project.name}.</p>}
          <p className="row"><Button appearance="primary" onClick={() => go("results")}>See the result</Button> {swap
            ? <><span className="small">Your own list takes the sample hospital's place, so the sample's list in Assets and its service space are deleted first.</span> <Button appearance="danger" onClick={async () => { await remove(); setSwap(false); setOwn(true); }} isLoading={removing}>Delete the sample and go on</Button> <Button onClick={() => setSwap(false)}>Keep the sample</Button></>
            : sure
            ? <><span className="small">{sample ? "This deletes the sample's list in Assets and its service space, with every task in it." : "The app stops checking this list. The records of closed recalls stay under Records, and your list in Assets and the tasks in Jira stay as they are. Check the same list again, and each unit picks up its task, with what was done, and your answers under Model names come back."}</span> <Button appearance={sample ? "danger" : "primary"} onClick={remove} isLoading={removing}>{sample ? "Delete both" : "Stop checking it"}</Button> <Button onClick={() => setSure(false)}>{sample ? "Keep them" : "Go on checking it"}</Button></>
            : <><Button onClick={() => setSure(true)}>{sample ? "Remove the sample hospital" : "Stop checking this list"}</Button>{sample && <Button appearance="subtle" onClick={() => setSwap(true)}>Check your own list instead</Button>}</>}</p>
        </div>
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
        <div className="ways">
          <div>
            <h3>Load a sample hospital</h3>
            <p>A US hospital's clinical equipment list: about 400 units with model, serial, ward and owner. The model names are real, and we placed some of the serials on real recalls' lists. It goes into Assets as a list of its own, and its tasks into a service space of their own. One click removes both.</p>
            <Button appearance="primary" onClick={load}>Load a sample hospital</Button>
          </div>
          <div>
            <h3>Try to catch it out</h3>
            <p>Pick any real recall and type a device of your own: a serial inside the recall's list, and one just outside it. Each comes back with its answer and the regulator's own line beside it.</p>
            <Button onClick={() => go("catch")}>Try to catch it out</Button>
          </div>
        </div>
        <p className="own-way">Your equipment list is in Assets already? <Button appearance="subtle" onClick={() => setOwn(true)}>Check your own list</Button></p>
        </>
      )}
      {!ready && run?.failed && <p className="problem">The check stopped: {run.failed} <Button onClick={remove} isLoading={removing}>Remove what was made and start again</Button></p>}
      {problem && <p className="problem">{problem}</p>}
    </section>
  );
}
