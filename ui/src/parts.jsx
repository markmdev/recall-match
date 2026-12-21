import Lozenge from "@atlaskit/lozenge";
import React from "react";
import { ANSWER, where, why } from "../../src/check/words.js";

// quotes that show the recall's words beside the unit, not the unit itself on its list
const NEUTRAL = new Set(["nearest", "outside", "missing", "gtin"]);

const LOOK = { yes: "removed", check: "moved", no: "success", unnamed: "default", none: "default", gone: "default" };

export const Answer = ({ answer }) => <Lozenge appearance={LOOK[answer]} isBold={answer === "yes"}>{ANSWER[answer]}</Lozenge>;

export const CLASS_WORDS = { I: "Class I", II: "Class II", III: "Class III" };
export const RecallClass = ({ value }) => <Lozenge appearance={value === "I" ? "removed" : "default"}>{CLASS_WORDS[value] ?? "Not classed yet"}</Lozenge>;

const JOINED = /([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)/;

// WHY: a serial, asset tag or recall number split at its hyphen reads as two numbers. Each is held on one line by its
// box and not by swapping in a non-breaking hyphen, so a serial copied from the page still matches.
export const whole = (text) => String(text).split(JOINED).map((piece, i) => (i % 2 ? <span key={i} className="whole">{piece}</span> : piece));

/** The recall's own line, with the unit marked in it; the start of a list that holds nothing like the unit has no mark. */
export function Quote({ quote }) {
  if (!quote) return null;
  const { text, from, to } = quote;
  const found = whole(text.slice(from, to));
  return (
    <figure className="quote">
      <blockquote>{whole(text.slice(0, from))}{quote.kind === "list" ? found : <mark className={NEUTRAL.has(quote.kind) ? "near" : undefined}>{found}</mark>}{whole(text.slice(to))}</blockquote>
      <figcaption>{where(quote)}</figcaption>
    </figure>
  );
}

/** An answer with its reason and the recall's line. */
export function Verdict({ answer, quote, id }) {
  return (
    <div className="verdict">
      <p><Answer answer={answer} /> <span>{whole(why(answer, quote, id))}</span></p>
      <Quote quote={quote} />
    </div>
  );
}

/** A unit in one line: what it is, where, and its serial. */
export const Unit = ({ unit }) => unit.model === undefined ? <span className="unit"><b>A unit no longer on your list</b></span> : <span className="unit"><b>{unit.type || unit.model}</b>, {unit.where} · <span className="whole">SN <code>{unit.serial}</code></span> <small><span className="whole">{unit.tag}</span> · {unit.maker} {unit.model}{unit.owner ? " · " + unit.owner : ""}</small></span>;

export const returnTo = (back) => (row) => {
  if (!row) return;
  window.scrollTo(0, back.y);
  row.focus({ preventScroll: true });
};

export const date = (iso) => (iso ? new Date(iso.length === 10 ? iso + "T12:00:00Z" : iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "");
export const count = (n, one, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
