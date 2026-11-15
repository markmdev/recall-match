import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useEffect, useState } from "react";
import { call } from "./api.js";
import { count, date } from "./parts.jsx";

const STEPS = [["list", "Making an equipment list in Assets"], ["project", "Making a service project for the tasks"], ["start", "Starting the check"]];

/** The two ways in, and the sample hospital as it loads. */
export function Start({ home, reload, go }) {
  const [step, setStep] = useState(null);
  const [problem, setProblem] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [sure, setSure] = useState(false);
  const run = home.run, ready = home.setup?.ready, loading = run?.kind === "load" && !run.done && !run.failed, working = step !== null || loading;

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
    const answer = await call("sample.remove").catch((error) => ({ problem: String(error?.message ?? error) }));
    setProblem(answer.problem ?? null);
    await reload();
    setRemoving(false);
    setSure(false);
  };

  return (
    <section className="start">
      <h2>Find every unit a recall names</h2>
      <p className="lead">{count(home.events, "FDA device recall")} ({count(home.lines, "product line")}) posted from {date(home.from)} to {date(home.to)} are read and ready. Recall Match holds each one against your equipment list in Assets, down to the serial number, and opens a service desk task for every unit a recall names.</p>

      {ready ? (
        <div className="loaded">
          <p><b>The sample hospital is loaded.</b> {count(home.setup.units, "unit")} are in Assets, and the tasks are in the service project {home.setup.project.name} ({home.setup.project.key}).</p>
          <p className="row"><Button appearance="primary" onClick={() => go("results")}>See the result</Button> {sure
            ? <><span className="small">This deletes the sample's list in Assets and its service project, with every task in it.</span> <Button appearance="danger" onClick={remove} isLoading={removing}>Delete both</Button> <Button onClick={() => setSure(false)}>Keep them</Button></>
            : <Button onClick={() => setSure(true)}>Remove the sample hospital</Button>}</p>
        </div>
      ) : working ? (
        <ol className="steps">
          {STEPS.map(([name, title], n) => {
            const at = step ? STEPS.findIndex(([s]) => s === step) : STEPS.length;
            return <li key={name} className={n < at ? "done" : n === at ? "now" : ""}>{n === at && <Spinner size="small" />} {title}</li>;
          })}
          {!step && <li className="now"><Spinner size="small" /> {run.step}</li>}
        </ol>
      ) : (
        <div className="ways">
          <div>
            <h3>Load a sample hospital</h3>
            <p>A US hospital's clinical equipment list: about 400 units with model, serial, ward and owner. The model names are real, and we placed some of the serials on real recalls' lists. It goes into Assets as a list of its own, and its tasks into a service project of their own. One click removes both.</p>
            <Button appearance="primary" onClick={load}>Load a sample hospital</Button>
          </div>
          <div>
            <h3>Try to catch it out</h3>
            <p>Pick any real recall and type a device of your own: a serial inside the recall's list, and one just outside it. Each comes back with its answer and the regulator's own line beside it.</p>
            <Button onClick={() => go("catch")}>Try to catch it out</Button>
          </div>
        </div>
      )}
      {!ready && run?.failed && <p className="problem">The check stopped: {run.failed} <Button onClick={remove} isLoading={removing}>Remove what was made and start again</Button></p>}
      {problem && <p className="problem">{problem}</p>}
    </section>
  );
}
