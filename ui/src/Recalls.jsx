import React, { useMemo } from "react";
import { RecallClass, count, returnTo } from "./parts.jsx";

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

// WHY: the FDA's product text runs to paragraphs, and often opens with the FDA's own field labels ("Brand Name: …
// Product Name: … Model/Catalog Number: …"). A row keeps the names from its first sentence, up to the first field that
// isn't a name; the recall's page has the rest.
const NAME_LABEL = /\b(?:brand|product|generic) name:\s*/gi;
const NEXT_FIELD = /[\s,;(]+(?:model|catalog|software|product description|component|udi|ref|part|item)\b[^:.]{0,24}:.*$/i;

// WHY: the FDA often gives the name twice, a brand and then the product ("MiniMed Flex MiniMed Flex Insulin Pump",
// "Resmed Astral 100/150 Resmed Astral 100/50 is a…"). A row says it once: a phrase said twice in a row is kept once,
// and a name that starts over ends there, unless the sentence is still running ("Spectral CT and Spectral CT 7500").
function once(name) {
  const said = name.replace(/(?<![^ ])(\S+(?: \S+){0,5}) \1(?![^ ])/g, "$1"), words = said.split(" ");
  const again = words.findIndex((word, i) => i > 1 && word === words[0] && words[i + 1] === words[1] && !/^[a-z]+$/.test(words[i - 1]));
  return again < 0 ? said : words.slice(0, again).join(" ");
}

const device = (product) => once(product.replace(NAME_LABEL, "").split(/\.\s/)[0].replace(NEXT_FIELD, "")).replace(/[\s.,;:…-]+$/, "");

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
              <tr key={r.event} ref={back?.row === "recall:" + r.event ? land : undefined} className={"class-" + (r.class ?? "none")} tabIndex={0} role="link" aria-label={`Open recall ${r.numbers[0]}, ${name}`} onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}>
                <td><RecallClass value={r.class} /><b title={r.numbers.join(", ")}>{r.numbers[0]}{r.numbers.length > 1 && ` +${r.numbers.length - 1}`}</b></td>
                <td title={r.product}><b>{name}</b><small>{r.firm}</small></td>
                <td>
                  {[[r.yes, "affected"], [r.check, "to look at"], [r.none, "no answer now"]].filter(([n]) => n).map(([n, word]) => <span key={word} className={"n " + word.split(" ")[0]}>{n} {word}</span>)}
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
