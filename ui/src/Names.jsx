import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import React, { useEffect, useRef, useState } from "react";
import { ANSWER } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { Failed, Loading, RecallClass, count, date } from "./parts.jsx";

const key = (l) => [l.maker, l.model, l.recall.number].join("|");

const Keys = ({ list }) => [...list].sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((k, i) => <React.Fragment key={k}>{i > 0 && ", "}<span className="key">{k}</span></React.Fragment>);

function Candidate({ l, busy, decide, undo, result, go }) {
  const [sure, setSure] = useState(false);
  const change = () => (l.state === "confirmed" ? setSure(true) : undo(l));
  return (
    <div className="names-recall" data-spelled={l.spelled} data-state={l.state}>
      <p><span className="small">The FDA writes</span> <b>{l.spelled}</b></p>
      <p className="small row"><RecallClass value={l.recall.class} /><span className="key">{l.recall.number}</span><span>{l.recall.firm}</span><span>posted {date(l.recall.posted)}</span></p>
      <p className="small">{l.recall.product}</p>
      {l.state === "asked" ? (
        <p className="row">
          <Button isLoading={busy === key(l) + true} isDisabled={busy === key(l) + false} onClick={() => decide(l, true)}>Same model</Button>
          <Button isLoading={busy === key(l) + false} isDisabled={busy === key(l) + true} onClick={() => decide(l, false)}>Not this one</Button>
        </p>
      ) : (
        <>
          <p className="row">
            <Lozenge appearance={l.state === "confirmed" ? "success" : "default"}>{l.state === "confirmed" ? "Same model" : "Not this one"}</Lozenge>
            <span className="small">{l.by}, {date(l.at)}</span>
            {!sure && <Button appearance="subtle" isLoading={busy === key(l) + "undo"} onClick={change}>Change answer</Button>}
          </p>
          {sure && (
            <>
              <p className="small">Any requests this answer opened are closed, and these units wait for your answer again.</p>
              <p className="row">
                <Button appearance="primary" isLoading={busy === key(l) + "undo"} onClick={async () => { await undo(l); setSure(false); }}>Change it</Button>
                <Button onClick={() => setSure(false)}>Keep it</Button>
              </p>
            </>
          )}
        </>
      )}
      {result?.problem && <p className="problem">{result.problem}</p>}
      {result?.closed && (
        <p className="note">
          Answer taken back.
          {result.closed.length > 0 && <> {count(result.closed.length, "request")} closed: <Keys list={result.closed} />.</>}
          {result.left?.length > 0 && <> Jira's workflow kept <Keys list={result.left} /> open: close {result.left.length === 1 ? "it" : "them"} in Jira yourself.</>}
        </p>
      )}
      {result?.answers?.length > 0 && (
        <p className="note row">
          <span>
            {count(result.answers.length, "unit")} checked against {l.recall.number}: {["yes", "check", "no"].map((a) => [a, result.answers.filter((x) => x.answer === a).length]).filter(([, n]) => n).map(([a, n]) => `${n} ${ANSWER[a].toLowerCase()}`).join(", ")}.
            {result.opened.length > 0 && <> {count(result.opened.length, "request")} opened.</>}
          </span>
          <Button onClick={() => go("recall:" + l.recall.event)}>Open the recall</Button>
        </p>
      )}
    </div>
  );
}

function Unplaced({ rows, title, says, headingRef, id }) {
  if (!rows.length) return null;
  return (
    <div className="unplaced" id={id}>
      <h3 tabIndex={headingRef ? -1 : undefined} ref={headingRef}>{title}</h3>
      <p className="small">{says(count(rows.reduce((n, u) => n + u.units, 0), "unit"))}</p>
      <ul>
        {rows.map((u) => <li key={u.maker + "\u0001" + u.model}><div><b>{u.maker}</b> {u.model}</div><small>{count(u.units, "unit")}</small></li>)}
      </ul>
    </div>
  );
}

export function Names({ go, focus = "" }) {
  const [data, error, reload] = useCall("links");
  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState({});
  const uncheckedRef = useRef(null);
  useEffect(() => {
    if (focus === "unchecked" && data && uncheckedRef.current) {
      uncheckedRef.current.scrollIntoView({ block: "start" });
      uncheckedRef.current.focus({ preventScroll: true });
    }
  }, [focus, data]);
  if (error) return <Failed what="The model names" error={error} again={reload} />;
  if (!data) return <Loading>Loading the model names…</Loading>;
  const { links, unplaced } = data;
  const say = async (l, pressed, name, payload) => {
    setBusy(key(l) + pressed);
    try {
      const answer = await call(name, payload).catch((error) => ({ problem: String(error?.message ?? error) }));
      setSaid((was) => ({ ...was, [key(l)]: answer }));
      await reload();
    } finally {
      setBusy(null);
    }
  };
  const decide = (l, yes) => say(l, yes, "links.decide", { link: { maker: l.maker, model: l.model, recall: l.recall.number }, yes });
  const undo = (l) => say(l, "undo", "links.undo", { maker: l.maker, model: l.model, recall: l.recall.number });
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
      <p className="lead">Your list writes these names differently from the FDA. Answer each once. Until you do, their units aren't checked against that recall.</p>
      {links.length === 0 && <p>Every model name on your list that a recall names is written the way the FDA writes it.</p>}
      {links.length > 0 && <p className="small">{waiting === 0 ? "Every name has an answer." : `${count(waiting, "answer")} still to give.`}</p>}
      {[...names.values()].map((group) => (
        <article key={group[0].maker + group[0].model} className="names-group">
          <h3>{group[0].maker} {group[0].model}</h3>
          <p className="small">{count(group[0].units, "unit")} on your list.{group.length > 1 && ` ${group.length} recalls may name it. Answer each: a model can be in more than one.`}</p>
          {group.map((l) => <Candidate key={key(l)} l={l} busy={busy} decide={decide} undo={undo} result={said[key(l)]} go={go} />)}
        </article>
      ))}
      <Unplaced
        rows={unplaced.filter((u) => u.why !== "short")}
        title="No recall in the past year names these makers"
        says={(units) => `The weekly check holds each new recall against their ${units}. If the FDA files a maker under a name the app doesn't know, a recall could still name its units.`}
      />
      <Unplaced
        id="unchecked-units"
        headingRef={uncheckedRef}
        rows={unplaced.filter((u) => u.why === "short")}
        title="Names too short to look for"
        says={(units) => `A name this short turns up inside too many others, so the app doesn't look for it, and their ${units} weren't checked against any recall. Write the model in full, the way its label does, and the next check looks for it.`}
      />
    </section>
  );
}
