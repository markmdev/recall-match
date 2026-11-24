import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useState } from "react";
import { ANSWER } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { RecallClass, count, date } from "./parts.jsx";

const key = (l) => [l.maker, l.model, l.recall.number].join("|");

/** One FDA recall that may name the list's model: its own spelling, and what the person said of it. */
function Candidate({ l, busy, decide, undo, result, go }) {
  const [sure, setSure] = useState(false);
  const change = () => (l.state === "confirmed" ? setSure(true) : undo(l));
  return (
    <div className={"candidate is-" + l.state} data-spelled={l.spelled}>
      <small>The FDA's recall {l.recall.number} <RecallClass value={l.recall.class} /></small>
      <b>{l.spelled}</b>
      <span>{l.recall.firm} · posted {date(l.recall.posted)}</span>
      <p className="product">{l.recall.product}</p>
      {l.state === "asked" ? (
        <p className="row">
          <Button appearance="primary" isLoading={busy === key(l) + true} onClick={() => decide(l, true)}>Same model</Button>
          <Button isLoading={busy === key(l) + false} onClick={() => decide(l, false)}>Not this one</Button>
        </p>
      ) : (
        <div className="said">
          <p>{l.state === "confirmed" ? "Same model" : "Not this one"}: {l.by}, {date(l.at)}</p>
          {!sure && <Button appearance="subtle" spacing="compact" isLoading={busy === key(l) + "undo"} onClick={change}>Change my answer</Button>}
          {sure && (
            <div className="sure">
              <p>Any tasks this answer opened are closed, and these units wait for your answer again.</p>
              <p className="row">
                <Button appearance="primary" isLoading={busy === key(l) + "undo"} onClick={async () => { await undo(l); setSure(false); }}>Change it</Button>
                <Button onClick={() => setSure(false)}>Keep it</Button>
              </p>
            </div>
          )}
        </div>
      )}
      {result?.problem && <p className="problem">{result.problem}</p>}
      {result?.answers?.length > 0 && (
        <p className="note">
          {count(result.answers.length, "unit")} checked against {l.recall.number}: {["yes", "check", "no"].map((a) => [a, result.answers.filter((x) => x.answer === a).length]).filter(([, n]) => n).map(([a, n]) => `${n} ${ANSWER[a].toLowerCase()}`).join(", ")}.
          {result.opened.length > 0 && <> {count(result.opened.length, "task")} opened.</>}
          {" "}<Button appearance="subtle" spacing="compact" onClick={() => go("recall:" + l.recall.event)}>The recall</Button>
        </p>
      )}
    </div>
  );
}

/** The names the hospital's list writes differently from the FDA: one card per name, its candidates side by side. */
export function Names({ go }) {
  const [data, error, reload] = useCall("links");
  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState({});
  if (error) return <p className="problem">{error}</p>;
  if (!data) return <Spinner />;
  const { links, unplaced } = data;
  const decide = async (l, yes) => {
    setBusy(key(l) + yes);
    const answer = await call("links.decide", { link: { maker: l.maker, model: l.model, recall: l.recall.number }, yes });
    setSaid({ ...said, [key(l)]: answer });
    await reload();
    setBusy(null);
  };
  const undo = async (l) => {
    setBusy(key(l) + "undo");
    await call("links.undo", { maker: l.maker, model: l.model, recall: l.recall.number });
    setSaid({ ...said, [key(l)]: undefined });
    await reload();
    setBusy(null);
  };
  const names = new Map();
  for (const l of links) {
    const name = l.maker + "\u0001" + l.model;
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(l);
  }
  const waiting = links.filter((l) => l.state === "asked").length;
  return (
    <section className="names">
      <h2>Model names</h2>
      <p className="lead">Your list writes these names differently from the FDA. Say once whether each recall names your model, and the app remembers. Until you do, their units are not checked against that recall.</p>
      {links.length === 0 && <p>Every model name on your list that a recall names is written the way the FDA writes it.</p>}
      {links.length > 0 && <p className="small">{waiting === 0 ? "Every name has an answer." : `${count(waiting, "answer")} still to give.`} <Button appearance="subtle" spacing="compact" onClick={() => go("results")}>Back to the result</Button></p>}
      {[...names.values()].map((group) => (
        <article key={group[0].maker + group[0].model} className="name">
          <div className="ours">
            <small>Your list</small>
            <b>{group[0].maker} {group[0].model}</b>
            <span>{count(group[0].units, "unit")}</span>
            {group.length > 1 && <p className="small">{group.length} recalls may name it. Answer each: a model can be in more than one.</p>}
          </div>
          <div className="candidates">
            {group.map((l) => <Candidate key={key(l)} l={l} busy={busy} decide={decide} undo={undo} result={said[key(l)]} go={go} />)}
          </div>
        </article>
      ))}
      {unplaced.length > 0 && (
        <div className="unplaced">
          <h3>Names the app couldn't place</h3>
          <p className="small">No recall the FDA posted names these the way your list writes them, so their {count(unplaced.reduce((n, u) => n + u.units, 0), "unit")} weren't checked against any. A recall can still name one if the FDA writes the maker another way, such as Draeger for Dräger.</p>
          <ul>
            {unplaced.map((u) => <li key={u.maker + "\u0001" + u.model}><b>{u.maker}</b> <span>{u.model}</span> <small>{count(u.units, "unit")}</small></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
