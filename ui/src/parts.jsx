import Button from "@atlaskit/button/new";
import Lozenge from "@atlaskit/lozenge";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import { router } from "@forge/bridge";
import React, { useLayoutEffect, useRef, useState } from "react";
import { ANSWER, where, why } from "../../src/check/words.js";
import { paragraphs, stopsShort } from "./alike.js";
import { LOST } from "./api.js";

// quotes that show the recall's words beside the unit, not the unit itself on its list
const NEUTRAL = new Set(["nearest", "outside", "missing", "gtin"]);

const LOOK = { yes: "removed", check: "moved", no: "success", unnamed: "default", none: "default", gone: "default" };

export const Answer = ({ answer, children = ANSWER[answer] }) => <Lozenge appearance={LOOK[answer]} isBold={answer === "yes"}>{children}</Lozenge>;

export const Loading = ({ children }) => <p className="loading" role="status"><Spinner label="" /> {children}</p>;

/** A page or answer that didn't come: what couldn't be loaded, and a way to ask again. What the app itself said is shown as it said it. */
export function Failed({ what, error, again }) {
  const [busy, setBusy] = useState(false);
  if (error !== LOST) return <p className="problem" role="alert">{error}</p>;
  const retry = async () => { setBusy(true); await again(); setBusy(false); };
  return (
    <div className="failed" role="alert">
      <SectionMessage appearance="warning" title={`${what} couldn't be loaded.`}>
        <p>{error}</p>
        <p className="row"><Button onClick={retry} isLoading={busy}>Try again</Button></p>
      </SectionMessage>
    </div>
  );
}

export const FdaLink = ({ href, children }) => <a href={href} onClick={(e) => { e.preventDefault(); router.open(href); }}>{children}</a>;

export const CLASS_WORDS = { I: "Class I", II: "Class II", III: "Class III" };
export const RecallClass = ({ value, quiet }) => <Lozenge appearance={value === "I" && !quiet ? "removed" : "default"}>{CLASS_WORDS[value] ?? "Not classed yet"}</Lozenge>;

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

/** The recall's line for an answer. An Affected unit with no line to show gets the FDA's page in its place. */
export function Evidence({ answer, quote, fda }) {
  if (quote?.text) return <Quote quote={quote} />;
  return answer === "yes" && fda ? <p><FdaLink href={fda}>Read the recall on the FDA's page</FdaLink></p> : null;
}

/** An answer with its reason and the recall's line. */
export function Verdict({ answer, quote, id, fda, named }) {
  return (
    <div className="verdict">
      <p><Answer answer={answer} /> <span>{whole(why(answer, quote, id, named))}</span></p>
      <Evidence answer={answer} quote={quote} fda={fda} />
    </div>
  );
}

export function Clamp({ lines = 3, children }) {
  const text = useRef(null);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    if (open) return;
    const watch = new ResizeObserver(() => setMore(text.current.scrollHeight > text.current.clientHeight + 1));
    watch.observe(text.current);
    return () => watch.disconnect();
  }, [open, children]);
  return (
    <>
      <div ref={text} className={open ? undefined : "clamp"} style={{ WebkitLineClamp: lines }}>{children}</div>
      {(more || open) && <button type="button" className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</button>}
    </>
  );
}

export const Asks = ({ action }) => <>{paragraphs(action)}{stopsShort(action) && <i>{"\n\n"}The FDA's copy stops here. The maker's letter has the rest.</i>}</>;

/** A unit in one line: what it is, where, and its serial. */
export const Unit = ({ unit }) => unit.model === undefined ? <span className="unit"><b>A unit no longer on your list</b></span> : <span className="unit"><b>{unit.type || unit.model}</b>, {unit.where} · <span className="whole">SN <code>{unit.serial}</code></span> <small><span className="whole">{unit.tag}</span> · {unit.maker} {unit.model}{unit.owner ? " · " + unit.owner : ""}</small></span>;

export const returnTo = (back) => (row) => {
  if (!row) return;
  window.scrollTo(0, back.y);
  row.focus({ preventScroll: true });
};

export const date = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: iso.length === 10 ? "UTC" : undefined }) : "");
export const count = (n, one, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
