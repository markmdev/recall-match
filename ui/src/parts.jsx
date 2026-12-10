import Lozenge from "@atlaskit/lozenge";
import React from "react";
import { ANSWER, where, why } from "../../src/check/words.js";

// quotes that show the recall's words beside the unit, not the unit itself on its list
const NEUTRAL = new Set(["nearest", "outside", "missing", "gtin"]);

const LOOK = { yes: "removed", check: "moved", no: "success", unnamed: "default", none: "default", gone: "default" };

export const Answer = ({ answer }) => <Lozenge appearance={LOOK[answer]} isBold={answer === "yes"}>{ANSWER[answer]}</Lozenge>;

export const CLASS_WORDS = { I: "Class I", II: "Class II", III: "Class III" };
export const RecallClass = ({ value }) => <Lozenge appearance={value === "I" ? "removed" : "default"}>{CLASS_WORDS[value] ?? "Not classed yet"}</Lozenge>;

/** The recall's own line, with the unit marked in it; the start of a list that holds nothing like the unit has no mark. */
export function Quote({ quote }) {
  if (!quote) return null;
  const { text, from, to } = quote;
  const found = text.slice(from, to);
  return (
    <figure className="quote">
      <blockquote>{text.slice(0, from)}{quote.kind === "list" ? found : <mark className={NEUTRAL.has(quote.kind) ? "near" : undefined}>{found}</mark>}{text.slice(to)}</blockquote>
      <figcaption>{where(quote)}</figcaption>
    </figure>
  );
}

/** An answer with its reason and the recall's line. */
export function Verdict({ answer, quote, id }) {
  return (
    <div className="verdict">
      <p><Answer answer={answer} /> <span>{why(answer, quote, id)}</span></p>
      <Quote quote={quote} />
    </div>
  );
}

/** A unit in one line: what it is, where, and its serial. */
export const Unit = ({ unit }) => unit.model === undefined ? <span className="unit"><b>A unit no longer on your list</b></span> : <span className="unit"><b>{unit.type || unit.model}</b>, {unit.where} · SN <code>{unit.serial}</code> <small>{unit.tag} · {unit.maker} {unit.model}{unit.owner ? " · " + unit.owner : ""}</small></span>;

export const date = (iso) => (iso ? new Date(iso.length === 10 ? iso + "T12:00:00Z" : iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "");
export const count = (n, one, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
