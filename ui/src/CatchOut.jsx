import Button from "@atlaskit/button/new";
import TextArea from "@atlaskit/textarea";
import Textfield from "@atlaskit/textfield";
import React, { useEffect, useRef, useState } from "react";
import { MAY_COVER } from "../../src/check/words.js";
import { call, useCall } from "./api.js";
import { device } from "./device.js";
import { Clamp, Failed, Loading, RecallClass, Verdict, count, date, whole } from "./parts.jsx";

function Listed({ serial, total, hits, pick }) {
  return (
    <section className="listed">
      <h3>{count(total, "recall")} may cover {whole(serial)}</h3>
      <p className="small">Another device can carry the same number, so check that the recall names yours.</p>
      {hits.map((r) => (
        <article key={r.number}>
          <h4>{device(r.product)}</h4>
          <p className="numbers"><RecallClass value={r.class} /> <b>{whole(r.number)}</b> · {r.firm}</p>
          <Verdict answer={r.answer} quote={r.quote} id={serial} fda={r.fda} named={MAY_COVER} />
          <Button onClick={() => pick(r.number, { model: r.model, serials: [serial] })}>Check more serials on this recall</Button>
        </article>
      ))}
    </section>
  );
}

/** What the words typed beside a number kept out of its results, and one press that looks the number up on its own. */
function Aside({ s, beside, alone }) {
  if (!s.inName && !s.others) return null;
  const more = `${count(s.others, "other recall")} may cover it`;
  return (
    <p className="aside small">
      {s.inName ? <>{whole(s.serial)} was read as part of the product's name.</> : s.total ? <>{count(s.others, "other recall")} may cover {whole(s.serial)}, without mentioning “{beside}”.</> : <>No recall that mentions “{beside}” lists {whole(s.serial)}, but {more}.</>}
      {" "}<button type="button" className="toggle" onClick={() => alone(s.serial)}>Check {whole(s.serial)} on its own</button>
    </p>
  );
}

function Found({ found, words, to, pick, alone, again }) {
  if (found?.words !== words) return <p className="small" role="status">Looking through the recalls…</p>;
  if (found.problem) return <Failed what="The results" error={found.problem} again={again} />;
  const listed = found.bySerial.filter((s) => s.total), missed = found.bySerial.filter((s) => !s.total && !s.others && !s.inName).map((s) => s.serial);
  const none = !found.total && !listed.length;
  const through = `This covers FDA recalls through ${date(to)}, and finding nothing doesn't clear a device.`;
  let message = "";
  if (missed.length) {
    message = found.beside
      ? `${missed.join(", ")} ${missed.length === 1 ? "isn't" : "aren't"} listed by serial.`
      : `No recall lists ${missed.join(", ")}. Search ${missed.length === 1 ? "its" : "their"} maker or model too.`;
  } else if (none) {
    message = found.beside && !found.bySerial.length ? `No recall mentions “${found.beside}”.` : "No recall matched directly.";
  }
  if (found.total && found.beside && found.bySerial.some((s) => !s.inName && !s.total)) {
    message += ` Showing recalls that mention “${found.beside}”.`;
  }
  if (none && missed.length && found.beside) message += ` No recall mentions “${found.beside}”.`;
  return (
    <div className="search">
      {found.assetSerials ? (
        <p className="small" role="status">
          {whole(words.trim())} is an asset tag on your list.{" "}
          {found.assetSerials.length ? found.assetSerials.map(({ serial, model }) => (
            <button type="button" className="toggle" key={serial} onClick={() => alone(`${model} ${serial}`)}>Check serial {whole(serial)}</button>
          )) : `No serial is recorded for this tag. ${through}`}
        </p>
      ) : message && <p className={none ? "searched" : "small"} role="status">{message} {through}</p>}
      {found.total > 0 && (
        <ul className="found">
          {found.recalls.map((r) => (
            <li key={r.number}><button type="button" onClick={() => pick(r.number)}><b>{r.number}</b> <RecallClass value={r.class} /> <span>{r.firm}</span><small>{device(r.product)}</small></button></li>
          ))}
          {found.total > found.recalls.length && <li className="more">{count(found.total, "recall")} match. These are the newest {found.recalls.length}; add a word to narrow it.</li>}
        </ul>
      )}
      {found.bySerial.map((s) => (
        <React.Fragment key={s.serial}>
          {s.total > 0 && <Listed {...s} pick={pick} />}
          <Aside s={s} beside={found.beside} alone={alone} />
        </React.Fragment>
      ))}
    </div>
  );
}

function Examples({ pick }) {
  const [examples, error, reload] = useCall("catch.examples");
  if (error) return <Failed what="The examples" error={error} again={reload} />;
  if (!examples) return <Loading>Loading examples…</Loading>;
  return (
    <>
      <h3>Examples</h3>
      <div className="examples">
        {examples.map((e) => (
          <button key={e.title} type="button" onClick={() => pick(e.recall.number, e)}>
            <b>{e.title}</b>
            <span>{e.says}</span>
            <small>{whole(`${e.recall.number} · ${e.serials.join(", ")}`)}</small>
          </button>
        ))}
      </div>
    </>
  );
}

/** The search box and everything it answers. to: the day the recalls it searches were last asked for. */
export function Lookup({ to, examples = false }) {
  const [words, setWords] = useState("");
  const searching = words.trim().length >= 3 || /\d/u.test(words);
  const [found, setFound] = useState(null);
  const [tries, setTries] = useState(0);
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
    const wait = setTimeout(() => call("recalls.search", { words }).catch((error) => ({ problem: error.message })).then((r) => live && setFound({ ...r, words })), 250);
    return () => { live = false; clearTimeout(wait); };
  }, [words, searching, tries]);

  const edit = (set, value) => {
    turn.current++;
    setResult(null);
    setBusy(false);
    set(value);
  };

  const search = (typed) => {
    setFound(null);
    edit(setWords, typed);
  };

  const pick = async (number, example) => {
    const mine = ++turn.current;
    setResult(null);
    setBusy(false);
    setChoosing(false);
    const r = example?.recall ?? await call("recalls.form", { number }).catch((error) => ({ problem: error.message }));
    if (mine !== turn.current) return;
    setFound(null);
    setWords("");
    if (!r || r.problem) { setRecall(null); setResult({ error: r?.problem ?? "That recall is no longer among the last 12 months' recalls.", again: () => pick(number, example) }); return; }
    setRecall(r);
    setModel(example?.model ?? r.models[0] ?? "");
    setSerials(example ? example.serials.join("\n") : "");
    if (example) ask(r.number, example.model, example.serials);
  };

  const ask = async (number, model, serials) => {
    const mine = ++turn.current, ids = [...new Set(serials.map((s) => s.trim()).filter(Boolean))];
    setResult(null);
    setBusy(true);
    const answer = await call("catch.ask", { number, model, serials: ids }).catch((error) => ({ problem: error.message }));
    if (mine !== turn.current) return;
    setBusy(false);
    // WHY: answers for only some of the serials sent would read as the whole list checked, so none of them shows.
    setResult(answer.problem ? { error: answer.problem } : answer.answers && answer.answers.length < ids.length ? { error: `Only ${answer.answers.length} of your ${count(ids.length, "serial")} were checked, so no answer is shown. Check fewer at a time.` } : answer);
  };

  const check = () => ask(recall.number, model, serials.split(/[\n,]+/));

  return (
    <div className="lookup">
      <label className="field">
        <span>Recall number, maker, product, or serial</span>
        <Textfield value={words} onChange={(event) => search(event.target.value)} placeholder="23D98124865J23 or Z-2207-2026" />
      </label>
      <p className="small through">FDA recalls through {date(to)}</p>
      {searching && <Found found={found} words={words} to={to} pick={pick} alone={search} again={() => { setFound(null); setTries(tries + 1); }} />}

      {examples && !searching && (recall && !choosing ? <p><Button appearance="subtle" onClick={() => setChoosing(true)}>Show examples</Button></p> : <Examples pick={pick} />)}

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
          <form onSubmit={(e) => { e.preventDefault(); check(); }}>
            <label className="field">
              <span>Model, as the recall writes it</span>
              <Textfield value={model} onChange={(e) => edit(setModel, e.target.value)} />
              {recall.models.length > 1 && <span className="chips">{recall.models.map((m) => <button type="button" key={m} onClick={() => edit(setModel, m)}>{m}</button>)}</span>}
            </label>
            <label className="field">
              <span>Serial or lot numbers, one on a line</span>
              <TextArea value={serials} onChange={(e) => edit(setSerials, e.target.value)} minimumRows={3} />
            </label>
            <Button type="submit" appearance="primary" isLoading={busy}>Check</Button>
          </form>
        </div>
      )}

      {!searching && result?.error && <Failed what="The answer" error={result.error} again={result.again ?? check} />}
      {!searching && result?.answers && (
        <div className="answers">
          {result.answers.map((a) => (
            <article key={a.serial}>
              <h4>{a.serial}</h4>
              <Verdict answer={a.answer} quote={a.quote} id={a.serial} fda={result.recall.fda} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export const CatchOut = ({ to }) => (
  <section className="catch">
    <h2>Check a serial</h2>
    <p className="lead">See which recalls list a serial, or check several against one recall.</p>
    <Lookup to={to} examples />
  </section>
);
