import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import TextArea from "@atlaskit/textarea";
import Textfield from "@atlaskit/textfield";
import React, { useEffect, useRef, useState } from "react";
import { call, useCall } from "./api.js";
import { device } from "./device.js";
import { Clamp, RecallClass, Verdict, count, date, whole } from "./parts.jsx";

const failed = (error) => String(error?.message ?? error);

const NO_MATCH = "No recall matched directly — search by recall number, maker, or product first, then check your serial against its FDA list. A search that finds nothing doesn't clear a device.";

function Listed({ serial, total, hits, pick }) {
  return (
    <section className="listed">
      <h3>{count(total, "recall")} may cover {whole(serial)}</h3>
      <p className="small">Another maker's device can carry the same number, so check that the recall names yours.</p>
      {hits.map((r) => (
        <article key={r.number}>
          <h4>{device(r.product)}</h4>
          <p className="numbers"><RecallClass value={r.class} /> <b>{whole(r.number)}</b> · {r.firm}</p>
          <Verdict answer={r.answer} quote={r.quote} id={serial} />
          <Button onClick={() => pick(r.number, { model: r.model, serials: [serial] })}>Check more serials on this recall</Button>
        </article>
      ))}
    </section>
  );
}

function Found({ found, words, pick }) {
  if (found?.words !== words) return <p className="small" role="status">Looking through the recalls…</p>;
  if (found.problem) return <p className="problem" role="alert">The search didn't work: {found.problem}</p>;
  const listed = found.bySerial.filter((s) => s.total), missed = found.bySerial.filter((s) => !s.total).map((s) => s.serial), none = !found.total && !listed.length;
  return (
    <div className="search">
      {(none || missed.length > 0) && <p className={none ? "searched" : "small"} role="status">{missed.length > 0 && `${missed.join(", ")}: `}{NO_MATCH}</p>}
      {listed.map((s) => <Listed key={s.serial} {...s} pick={pick} />)}
      {found.total > 0 && (
        <ul className="found">
          {found.recalls.map((r) => (
            <li key={r.number}><button type="button" onClick={() => pick(r.number)}><b>{r.number}</b> <RecallClass value={r.class} /> <span>{r.firm}</span><small>{r.product}</small></button></li>
          ))}
          {found.total > found.recalls.length && <li className="more">{count(found.total, "recall")} match. These are the newest {found.recalls.length}; add a word to narrow it.</li>}
        </ul>
      )}
    </div>
  );
}

export function CatchOut() {
  const [examples] = useCall("catch.examples");
  const [words, setWords] = useState("");
  const searching = words.trim().length >= 3 || /\d/u.test(words);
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
    if (!searching) { setFound(null); return; }
    let live = true;
    const wait = setTimeout(() => call("recalls.search", { words }).catch((error) => ({ problem: failed(error) })).then((r) => live && setFound({ ...r, words })), 250);
    return () => { live = false; clearTimeout(wait); };
  }, [words, searching]);

  const search = (event) => {
    turn.current++;
    setBusy(false);
    setFound(null);
    setWords(event.target.value);
  };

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
      <p className="lead">See which recalls list a serial, or check several against one recall.</p>

      <label className="field">
        <span>Recall number, maker, product, or serial</span>
        <Textfield value={words} onChange={search} placeholder="23D98124865J23 or Z-2207-2026" />
      </label>
      {searching && <Found found={found} words={words} pick={pick} />}

      {!searching && (recall && !choosing ? (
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
      ))}

      {!searching && recall && (
        <div className="asked">
          <div className="recall">
            <h3>{recall.number} <RecallClass value={recall.class} /></h3>
            <p className="firm">{recall.firm} · posted {date(recall.posted)}</p>
            <div className="product"><Clamp lines={6}>{recall.product}</Clamp></div>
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

      {!searching && result?.error && <p className="problem" role="alert">{result.error}</p>}
      {!searching && result?.answers && (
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
