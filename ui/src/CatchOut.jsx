import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import TextArea from "@atlaskit/textarea";
import Textfield from "@atlaskit/textfield";
import React, { useEffect, useRef, useState } from "react";
import { call, useCall } from "./api.js";
import { RecallClass, Verdict, count, date, whole } from "./parts.jsx";

const failed = (error) => String(error?.message ?? error);

export function CatchOut() {
  const [examples] = useCall("catch.examples");
  const [words, setWords] = useState("");
  const [found, setFound] = useState(null);
  const [recall, setRecall] = useState(null);
  const [model, setModel] = useState("");
  const [serials, setSerials] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // WHY: a recall picked or a check sent takes the next turn, and an answer that comes back after a later turn belongs to a question the page no longer shows.
  const turn = useRef(0);

  useEffect(() => {
    if (words.trim().length < 3) { setFound(null); return; }
    let live = true;
    const wait = setTimeout(() => call("recalls.search", { words }).then((r) => live && setFound(r), (error) => live && setFound({ recalls: [], total: 0, problem: failed(error) })), 250);
    return () => { live = false; clearTimeout(wait); };
  }, [words]);

  const pick = async (number, example) => {
    const mine = ++turn.current;
    setResult(null);
    setBusy(false);
    setChoosing(false);
    const r = example?.recall ?? await call("recalls.form", { number }).catch((error) => ({ problem: failed(error) }));
    if (mine !== turn.current) return;
    setFound(null);
    setWords("");
    if (!r || r.problem) { setRecall(null); setResult({ error: r?.problem ?? "That recall is no longer among the last 12 months' recalls." }); return; }
    setRecall(r);
    setModel(example?.model ?? r.models[0] ?? "");
    setSerials(example ? example.serials.join("\n") : "");
    if (example) ask(r.number, example.model, example.serials);
  };

  const ask = async (number, model, serials) => {
    const mine = ++turn.current, ids = [...new Set(serials.map((s) => s.trim()).filter(Boolean))];
    setResult(null);
    setBusy(true);
    const answer = await call("catch.ask", { number, model, serials: ids }).catch((error) => ({ problem: failed(error) }));
    if (mine !== turn.current) return;
    setBusy(false);
    // WHY: answers for only some of the serials sent would read as the whole list checked, so none of them shows.
    setResult(answer.problem ? { error: answer.problem } : answer.answers && answer.answers.length < ids.length ? { error: `Only ${answer.answers.length} of your ${count(ids.length, "serial")} were checked, so no answer is shown. Check fewer at a time.` } : answer);
  };

  return (
    <section className="catch">
      <h2>Check a serial</h2>
      <p className="lead">Pick a recall, enter a model and serials, and see the FDA's own line.</p>

      <label className="field">
        <span>Recall number, maker or product</span>
        <Textfield value={words} onChange={(e) => setWords(e.target.value)} placeholder="Z-2207-2026, or: anesthesia workstation" />
      </label>
      {found && (
        <ul className="found">
          {found.recalls.map((r) => (
            <li key={r.number}><button onClick={() => pick(r.number)}><b>{r.number}</b> <RecallClass value={r.class} /> <span>{r.firm}</span><small>{r.product}</small></button></li>
          ))}
          <li className={found.problem ? "more problem" : "more"}>{found.problem ? `The search didn't work: ${found.problem}` : found.total > found.recalls.length ? `${count(found.total, "recall")} match. These are the newest ${found.recalls.length}; add a word to narrow it.` : found.total ? "" : "No recall from the last 12 months has those words."}</li>
        </ul>
      )}

      {recall && !choosing ? (
        <p><Button appearance="subtle" onClick={() => setChoosing(true)}>Show examples</Button></p>
      ) : (
        <>
          <h3>Examples</h3>
          <div className="examples">
            {examples ? examples.map((e) => (
              <button key={e.title} type="button" onClick={() => pick(e.recall.number, e)}>
                <b>{e.title}</b>
                <span>{e.says}</span>
                <small>{whole(`${e.recall.number} · ${e.serials.join(", ")}`)}</small>
              </button>
            )) : <Spinner />}
          </div>
        </>
      )}

      {recall && (
        <div className="asked">
          <div className="recall">
            <h3>{recall.number} <RecallClass value={recall.class} /></h3>
            <p className="firm">{recall.firm} · posted {date(recall.posted)}</p>
            <p className="product">{recall.product}</p>
            <details>
              <summary>The recall's lot and serial text ({count(recall.chars, "character")})</summary>
              <pre>{whole(recall.text)}{recall.chars > recall.text.length ? "\n…" : ""}</pre>
            </details>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(recall.number, model, serials.split(/[\n,]+/)); }}>
            <label className="field">
              <span>Model, as the recall writes it</span>
              <Textfield value={model} onChange={(e) => setModel(e.target.value)} />
              {recall.models.length > 1 && <span className="chips">{recall.models.map((m) => <button type="button" key={m} onClick={() => setModel(m)}>{m}</button>)}</span>}
            </label>
            <label className="field">
              <span>Serial or lot numbers, one on a line</span>
              <TextArea value={serials} onChange={(e) => setSerials(e.target.value)} minimumRows={3} />
            </label>
            <Button type="submit" appearance="primary" isLoading={busy}>Check</Button>
          </form>
        </div>
      )}

      {result?.error && <p className="problem" role="alert">{result.error}</p>}
      {result?.answers && (
        <div className="answers">
          {result.answers.map((a) => (
            <article key={a.serial}>
              <h4>{a.serial}</h4>
              <Verdict answer={a.answer} quote={a.quote} id={a.serial} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
