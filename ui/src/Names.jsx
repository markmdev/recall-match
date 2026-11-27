import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useState } from "react";
import { ANSWER } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { RecallClass, count, date } from "./parts.jsx";

/** The names the hospital's list writes differently from the FDA: a person says once which are the same model. */
export function Names({ go }) {
  const [data, error, reload] = useCall("links");
  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState({});
  if (error) return <p className="problem">{error}</p>;
  if (!data) return <Spinner />;
  const { links } = data;
  const key = (l) => [l.maker, l.model, l.recall.number].join("|");
  const decide = async (l, yes) => {
    setBusy(key(l) + yes);
    const answer = await call("links.decide", { link: { maker: l.maker, model: l.model, recall: l.recall.number }, yes });
    setSaid({ ...said, [key(l)]: answer });
    await reload();
    setBusy(null);
  };
  return (
    <section className="names">
      <h2>Model names</h2>
      <p className="lead">Your list writes these names differently from the FDA. Say once whether they are the same model, and the app remembers. Until you do, their units are not checked against that recall.</p>
      {links.length === 0 && <p>Every model name on your list that a recall names is written the way the FDA writes it.</p>}
      {links.map((l) => {
        const result = said[key(l)];
        return (
          <article key={key(l)} className={"name " + l.state} data-spelled={l.spelled}>
            <div className="sides">
              <div><small>Your list</small><b>{l.maker} {l.model}</b><span>{count(l.units, "unit")}</span></div>
              <div><small>The FDA's recall {l.recall.number} <RecallClass value={l.recall.class} /></small><b>{l.spelled}</b><span>{l.recall.firm} · posted {date(l.recall.posted)}</span></div>
            </div>
            <p className="product">{l.recall.product}</p>
            <p className="row">
              <Button appearance={l.state === "asked" ? "primary" : "default"} isDisabled={l.state === "confirmed"} isLoading={busy === key(l) + true} onClick={() => decide(l, true)}>Confirm: the same model</Button>
              <Button isDisabled={l.state !== "asked"} isLoading={busy === key(l) + false} onClick={() => decide(l, false)}>Not this one</Button>
              {l.state !== "asked" && <span className="small">{l.state === "confirmed" ? "Confirmed" : "Not this one"}, {l.by}, {date(l.at)}</span>}
            </p>
            {result?.problem && <p className="problem">{result.problem}</p>}
            {result?.answers?.length > 0 && (
              <p className="note">
                {count(result.answers.length, "unit")} checked against {l.recall.number}: {["yes", "check", "no"].map((a) => [a, result.answers.filter((x) => x.answer === a).length]).filter(([, n]) => n).map(([a, n]) => `${n} ${ANSWER[a].toLowerCase()}`).join(", ")}.
                {result.opened.length > 0 && <> {count(result.opened.length, "task")} opened: {result.opened.map((t) => t.key).join(", ")}.</>}
                {" "}<Button appearance="subtle" onClick={() => go("recall:" + l.recall.event)}>The recall</Button>
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
