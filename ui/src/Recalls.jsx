import Spinner from "@atlaskit/spinner";
import React from "react";
import { useCall } from "./api.js";
import { RecallClass, count, date } from "./parts.jsx";

/** The recalls that name a model on the hospital's list. */
export function Recalls({ go }) {
  const [recalls, error] = useCall("recalls.mine");
  if (error) return <p className="problem">{error}</p>;
  if (!recalls) return <Spinner />;
  return (
    <section>
      <h2>{count(recalls.length, "recall")} name a model you own</h2>
      <table className="recalls">
        <thead><tr><th>Recall</th><th>Product</th><th>Your units</th><th>Tasks</th></tr></thead>
        <tbody>
          {recalls.map((r) => (
            <tr key={r.event} onClick={() => go("recall:" + r.event)}>
              <td><RecallClass value={r.class} /><b>{r.numbers[0]}</b>{r.numbers.length > 1 && <small> and {r.numbers.length - 1} more</small>}<small>posted {date(r.posted)}</small></td>
              <td><b>{r.firm}</b><small>{r.product}</small></td>
              <td>{[[r.yes, "affected"], [r.check, "to look at"], [r.none, "no answer now"], [r.no, "clear"]].filter(([n]) => n).map(([n, word]) => <span key={word} className={"n " + word.split(" ")[0]}>{n} {word}</span>)}</td>
              <td>{r.closed ? <span className="n closed">Closed {date(r.closed.closed_at)}</span> : r.reopened ? <span className="n reopened">Open again: Jira no longer confirms it closed</span> : r.open + r.done === 0 ? <span className="n">None needed</span> : <span className="n">{r.done} of {r.open + r.done} done</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
