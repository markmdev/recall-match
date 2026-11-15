import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import TextArea from "@atlaskit/textarea";
import Textfield from "@atlaskit/textfield";
import React, { useEffect, useState } from "react";
import { call, useCall } from "./api.js";
import { RecallClass, Verdict, count, date } from "./parts.jsx";

/** Any real recall, a device of your own, and the answer with the recall's line beside it. */
export function CatchOut() {
  const [examples] = useCall("catch.examples");
  const [words, setWords] = useState("");
  const [found, setFound] = useState(null);
  const [recall, setRecall] = useState(null);
  const [model, setModel] = useState("");
  const [serials, setSerials] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (words.trim().length < 3) { setFound(null); return; }
    let live = true;
    const wait = setTimeout(() => call("recalls.search", { words }).then((r) => live && setFound(r)), 250);
    return () => { live = false; clearTimeout(wait); };
  }, [words]);

  const pick = async (number, example) => {
    setResult(null);
    const r = example?.recall ?? await call("recalls.form", { number });
    setRecall(r);
    setModel(example?.model ?? r.models[0] ?? "");
    setSerials(example ? example.serials.join("\n") : "");
    setFound(null);
    setWords("");
    if (example) ask(r.number, example.model, example.serials);
  };

  const ask = async (number, model, serials) => {
    setBusy(true);
    setResult(await call("catch.ask", { number, model, serials }));
    setBusy(false);
  };

  return (
    <section className="catch">
      <h2>Try to catch it out</h2>
      <p className="lead">Pick any real recall from the last 12 months. Type a device of your own: a serial the recall's list names, and one it doesn't. Each comes back with its answer and the regulator's own line.</p>

      <div className="examples">
        {examples ? examples.map((e) => (
          <button key={e.title} onClick={() => pick(e.recall.number, e)}>
            <b>{e.title}</b>
            <span>{e.says}</span>
            <small>{e.recall.number} · {e.serials.join(", ")}</small>
          </button>
        )) : <Spinner />}
      </div>

      <label className="field">
        <span>Find a recall by its number, its maker or its product</span>
        <Textfield value={words} onChange={(e) => setWords(e.target.value)} placeholder="Z-2207-2026, or: anesthesia workstation" />
      </label>
      {found && (
        <ul className="found">
          {found.recalls.map((r) => (
            <li key={r.number}><button onClick={() => pick(r.number)}><b>{r.number}</b> <RecallClass value={r.class} /> <span>{r.firm}</span><small>{r.product}</small></button></li>
          ))}
          <li className="more">{found.total > found.recalls.length ? `${count(found.total, "recall")} match. These are the newest ${found.recalls.length}; add a word to narrow it.` : found.total ? "" : "No recall from the last 12 months has those words."}</li>
        </ul>
      )}

      {recall && (
        <div className="asked">
          <div className="recall">
            <h3>{recall.number} <RecallClass value={recall.class} /></h3>
            <p className="firm">{recall.firm} · posted {date(recall.posted)}</p>
            <p className="product">{recall.product}</p>
            <details>
              <summary>The recall's lot and serial text ({count(recall.chars, "character")})</summary>
              <pre>{recall.text}{recall.chars > recall.text.length ? "\n…" : ""}</pre>
            </details>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(recall.number, model, serials.split(/[\n,]+/)); }}>
            <label className="field">
              <span>Model, as the recall writes it</span>
              <Textfield value={model} onChange={(e) => setModel(e.target.value)} />
              {recall.models.length > 1 && <span className="chips">{recall.models.map((m) => <button type="button" key={m} onClick={() => setModel(m)}>{m}</button>)}</span>}
            </label>
            <label className="field">
              <span>Serial or lot numbers of your own, one on a line</span>
              <TextArea value={serials} onChange={(e) => setSerials(e.target.value)} minimumRows={3} />
            </label>
            <Button type="submit" appearance="primary" isLoading={busy}>Check</Button>
          </form>
        </div>
      )}

      {result?.error && <p className="problem">{result.error}</p>}
      {result?.answers && (
        <div className="answers">
          {!result.named && <p className="problem">This recall doesn't name a model "{model}", so nothing of that model is on its list.</p>}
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
