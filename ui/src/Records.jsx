import Button from "@atlaskit/button/new";
import EmptyState from "@atlaskit/empty-state";
import Lozenge from "@atlaskit/lozenge";
import React, { useMemo } from "react";
import { useCall } from "./api.js";
import { Failed, Loading, RecallClass, count, date, returnTo } from "./parts.jsx";
import { Record } from "./RecallPage.jsx";

export function Records({ go, back }) {
  const land = useMemo(() => back && returnTo(back), [back]);
  const [records, error, reload] = useCall("records");
  if (error) return <Failed what="The records" error={error} again={reload} />;
  if (!records) return <Loading>Loading the records…</Loading>;
  return (
    <section>
      <h2>Records</h2>
      <p className="lead">A printable record of each closed recall.</p>
      {records.length === 0 ? (
        <EmptyState
          header="No closed recalls yet"
          description="Close a recall once every unit on it is dealt with, and its record is kept here."
          primaryAction={<Button appearance="primary" onClick={() => go("recalls")}>Open recalls</Button>}
        />
      ) : (
        <div className="table-wrap">
          <table className="recalls">
            <thead><tr><th>Recall</th><th>Product</th><th>Units</th><th>Closed</th></tr></thead>
            <tbody>
              {records.map((r) => {
                const open = () => go(`record:${r.event}|${r.at}`);
                return (
                  <tr key={r.event + r.at} ref={back?.row === `record:${r.event}|${r.at}` ? land : undefined} tabIndex={0} role="link" aria-label={`Open the record of recall ${r.numbers[0]}`} onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
                    <td><RecallClass value={r.class} /><b>{r.numbers[0]}</b>{r.numbers.length > 1 && <small> and {r.numbers.length - 1} more</small>}<small>posted {date(r.posted)}</small></td>
                    <td><b>{r.firm}</b><small>{r.product}</small></td>
                    <td><span className="n">{count(r.units, "unit")}</span>{r.sample ? <small><Lozenge>Sample hospital</Lozenge></small> : <small>{r.list}</small>}</td>
                    <td><span className="n closed">{date(r.at)}</span><small>{r.by}</small></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function KeptRecord({ event, at, go }) {
  const [r, error, reload] = useCall("record", { event, at });
  const page = (shown) => <section className="recall-page"><p className="noprint"><Button appearance="subtle" onClick={() => go("records")}>← All records</Button></p>{shown}</section>;
  if (error) return page(<Failed what="The record" error={error} again={reload} />);
  if (r === undefined) return page(<Loading>Loading the record…</Loading>);
  return page(
    <>
      {r?.sample && <p className="note"><b>Sample hospital.</b> This recall was closed on the sample hospital: its units are made up, and its requests in Jira went with the sample's service space if the sample has been removed since.</p>}
      {r ? <Record r={r} /> : <p>This record is no longer here.</p>}
    </>
  );
}
