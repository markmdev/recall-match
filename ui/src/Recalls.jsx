import React, { useMemo } from "react";
import { device } from "./device.js";
import { Answer, RecallClass, count, returnTo } from "./parts.jsx";

const DAY = 86400000;
const RANK = { I: 0, II: 1, III: 2 };

const day = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" });

// WHY: a date weeks away needs no countdown; inside two weeks, or late, the row says how close it is.
function Due({ due }) {
  const days = Math.round((Date.parse(due + "T12:00:00") - Date.parse(new Date().toISOString().slice(0, 10) + "T12:00:00")) / DAY);
  return (
    <>
      <span className="n due">{day(due)}</span>
      {days < 0 ? <span className="n late">{count(-days, "day")} late</span> : days <= 14 && <span className="n">{days > 1 ? `${days} days left` : days === 1 ? "1 day left" : "today"}</span>}
    </>
  );
}

const closedOn = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });

function Requests({ recall, waits }) {
  if (recall.closed) return <span className="n closed">Closed {closedOn(recall.closed.closed_at)}</span>;
  if (recall.reopened) return <span className="n reopened" title="Jira no longer confirms every request on it is done">Open again</span>;
  if (recall.open + recall.done === 0) return waits ? <span className="n reopened">No request yet</span> : <span className="n">None needed</span>;
  return <span className="n">{recall.done}/{recall.open + recall.done} done</span>;
}

export function Recalls({ recalls, work, go, back }) {
  const land = useMemo(() => back && returnTo(back), [back]);
  const waits = (r) => !r.closed && (r.reopened || work.has(r.event));
  const rows = [...recalls].sort((a, b) =>
    (RANK[a.class] ?? 3) - (RANK[b.class] ?? 3)
    || Number(waits(b)) - Number(waits(a))
    || String(work.get(a.event) ?? "9").localeCompare(String(work.get(b.event) ?? "9"))
    || (a.posted < b.posted ? 1 : -1));
  return (
    <div className="table-wrap">
      <table className="recalls">
        {/* WHY: the device name is the only column worth the slack; the others keep to their content. */}
        <thead><tr><th>Recall</th><th style={{ width: "100%" }}>Device</th><th>Your units</th><th>Due</th><th>Requests</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const open = () => go("recall:" + r.event), due = waits(r) ? work.get(r.event) : null, name = device(r.product);
            return (
              <tr key={r.event} ref={back?.row === "recall:" + r.event ? land : undefined} className={r.closed ? "shut" : "class-" + (r.class ?? "none")} tabIndex={0} role="link" aria-label={`Open recall ${r.numbers[0]}, ${name}`} onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
                <td><RecallClass value={r.class} quiet={Boolean(r.closed)} /><b title={r.numbers.join(", ")}>{r.numbers[0]}{r.numbers.length > 1 && ` +${r.numbers.length - 1}`}</b></td>
                <td title={r.product}><b>{name}</b><small>{r.firm}</small></td>
                <td>
                  {[[r.yes, "affected", "yes"], [r.check, "to look at", "check"], [r.none, "no answer now"]].filter(([n]) => n).map(([n, word, answer]) => <span key={word} className="n">{answer && !r.closed ? <Answer answer={answer}>{n} {word}</Answer> : `${n} ${word}`}</span>)}
                  {r.yes + r.check + r.none === 0 && <span className="n">{r.no} clear</span>}
                </td>
                <td>{due ? <Due due={due} /> : <span className="n" aria-label="No due date">–</span>}</td>
                <td><Requests recall={r} waits={waits(r)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
