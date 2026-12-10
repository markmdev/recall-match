import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import Spinner from "@atlaskit/spinner";
import React from "react";
import { useCall } from "./api.js";
import { RecallClass, count, date } from "./parts.jsx";
import { Record } from "./RecallPage.jsx";

export function Records({ go }) {
  const [records, error] = useCall("records");
  if (error) return <p className="problem">{error}</p>;
  if (!records) return <Spinner />;
  return (
    <section>
      <h2>Records of closed recalls</h2>
      <p className="lead">Each record stays as it stood when its recall was closed: every unit, what was done, by whom and when, with the recall's line. It stays even after the app stops checking that list, and after the sample hospital is removed.</p>
      {records.length === 0 ? <p>No recall is closed yet.</p> : (
        <table className="recalls">
          <thead><tr><th>Recall</th><th>Product</th><th>Units</th><th>Closed</th></tr></thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.event + r.at} onClick={() => go(`record:${r.event}|${r.at}`)}>
                <td><RecallClass value={r.class} /><b>{r.numbers[0]}</b>{r.numbers.length > 1 && <small> and {r.numbers.length - 1} more</small>}<small>posted {date(r.posted)}</small></td>
                <td><b>{r.firm}</b><small>{r.product}</small></td>
                <td><span className="n">{count(r.units, "unit")}</span>{r.sample ? <small><Lozenge>Sample hospital</Lozenge></small> : <small>{r.list}</small>}</td>
                <td><span className="n closed">{date(r.at)}</span><small>{r.by}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function KeptRecord({ event, at, go }) {
  const [r, error] = useCall("record", { event, at });
  if (error) return <p className="problem">{error}</p>;
  if (r === undefined) return <Spinner />;
  return (
    <section className="recall-page">
      <p className="noprint"><Button appearance="subtle" onClick={() => go("records")}>← All records</Button></p>
      {r?.sample && <p className="note"><b>Sample hospital.</b> This recall was closed on the sample hospital: its units are made up, and its requests in Jira went with the sample's service space if the sample has been removed since.</p>}
      {r ? <Record r={r} /> : <p>This record is no longer here.</p>}
    </section>
  );
}
