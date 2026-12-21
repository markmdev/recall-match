import Button from "@atlaskit/button/new";
import React from "react";
import { ANSWER } from "../../src/check/words.js";
import { useCall } from "./api.js";
import { first, fresh, now } from "./fresh.js";
import { Answer, Unit, Verdict, count, date, whole } from "./parts.jsx";

const sum = (row) => row.yes + row.check + row.no + row.waiting;

const shortDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" });

// WHY: Setup shows this one line, so the numbers have a single home and Setup never reads the measure files itself.
export function AccuracyLine({ go }) {
  return (
    <p className="setup-stat">
      <span>Checked on {fresh.recalls} random FDA recalls ({count(now.named.all, "recalled unit")}): <b>{now.named.yes} found</b>, {now.named.check} sent to a person, {now.named.no} missed. {now.unnamed.yes === 0 ? "None" : now.unnamed.yes} of {count(now.unnamed.all, "clear unit")} called affected; {now.unnamed.check} sent to a person.</span>
      <Button onClick={() => go("accuracy")}>See accuracy report</Button>
    </p>
  );
}

const WORST = { yesno: 0, noyes: 1, checkno: 2, checkyes: 3, yescheck: 4, nocheck: 5 };

const SUMMARY = [
  ["Recalled units", "named", "all"],
  ["found", "named", "yes"],
  ["sent to a person", "named", "check"],
  ["missed", "named", "no", true],
  ["The same units, before any model name is confirmed", "alone", "all"],
  ["found", "alone", "yes"],
  ["sent to a person", "alone", "check"],
  ["waiting for a person to confirm the model name", "alone", "waiting"],
  ["missed", "alone", "no", true],
  ["Clear units, which no recall names", "unnamed", "all"],
  ["left alone", "unnamed", "no"],
  ["sent to a person", "unnamed", "check"],
  ["called affected", "unnamed", "yes", true],
  ["Units the FDA recall text leaves to a person", "open", "all"],
  ["sent to a person", "open", "check"],
  ["called affected", "open", "yes"],
  ["cleared", "open", "no"],
];

const MODEL_NAMES = [
  ["Units of a model a recall names", "links", "all"],
  ["matched by the name as the list writes it", "links", "exact"],
  ["matched once a person confirmed the name", "links", "person"],
  ["never matched to the recall", "links", "none", true],
  ["Units of a model no recall names", "strays", "all"],
  ["never matched to a recall", "strays", "none"],
  ["offered to a person to confirm", "strays", "person"],
  ["matched to a recall by name", "strays", "exact", true],
];

const TESTS = [[now, "Current"], [fresh, `${shortDate(fresh.on)} test`], [first, `${shortDate(first.on)} test`]];

// WHY: the reason beside each unit was written for the people who built the check, in their words. The page says it
// in a hospital's words; the measure files stay as they were written.
const READER_WORDS = [
  ["(checked against the 60,000 characters given; the cut part holds only later serials)", "(checked the part of the FDA text covering this serial range; later serials follow further down)"],
  ["the 60,000 characters given (the text is cut)", "the part of the FDA text read for the test (the full text runs longer)"],
  ["the 60,000 characters given", "the part of the FDA text read for the test"],
  ["the cut-off rest", "the rest"],
  ["Hard to tell: the code text reads", "Unclear from the FDA wording:"],
  ["Hard to tell from the text", "Unclear from the FDA wording"],
  ["Hard to tell:", "Unclear from the FDA wording:"],
  ["The row", "The equipment list"],
  ["the row", "the equipment list"],
];
const inReaderWords = (why) => READER_WORDS.reduce((words, [theirs, ours]) => words.replaceAll(theirs, ours), why);

function modelNameWords(w) {
  if (w.link && w.linked === "none") return "The check never matched this unit's model name to the recall.";
  if (!w.link && w.linked === "exact") return "The check matched this unit to the recall by its model name, though the recall doesn't name this model.";
  return null;
}

function Counts({ rows }) {
  return (
    <div className="table-wrap">
      <table className="measures">
        <thead><tr><th></th>{TESTS.map(([, title]) => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>
          {rows.map(([words, group, key, bad]) => (
            <tr key={group + key} className={key === "all" ? "group" : undefined}>
              <td>{words}</td>
              {TESTS.map(([m, title]) => <td key={title} className={bad && m[group][key] > 0 ? "bad" : undefined}>{m[group][key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Differ({ m, title }) {
  const differ = [...m.differ].sort((a, b) => WORST[a.expect + a.answer] - WORST[b.expect + b.answer]);
  if (differ.length === 0) return null;
  return (
    <details>
      <summary>{title}: {count(differ.length, "unit")} the check answered differently from the FDA recall text</summary>
      {differ.map((w) => (
        <article key={w.recall + w.id} className="differ">
          <p><b>{w.maker} {w.model}</b> · <code className="whole">{w.id}</code> <small className="nowrap">{w.recall}</small></p>
          <p className="small">The FDA recall text says <Answer answer={w.expect} />, the check said <Answer answer={w.answer} /></p>
          {modelNameWords(w) && <p className="small">{modelNameWords(w)}</p>}
          <p className="small">{whole(inReaderWords(w.why))}</p>
        </article>
      ))}
    </details>
  );
}

function Fresh() {
  return (
    <>
      <h3>How it was tested</h3>
      <p className="lead small">Two tests, each on {count(fresh.recalls, "FDA recall")} drawn at random from the past year. The units were written the way a hospital's list writes them, and the right answer for each was read from the FDA recall text before the check ran.</p>
      <p className="lead small">Current is today's check on the {shortDate(fresh.on)} recalls. The {shortDate(fresh.on)} and {shortDate(first.on)} columns are each test's result on the day it was first run, kept as they were.</p>
      <p className="lead small">Where a list writes a model's name differently from the FDA, the check waits for a person to confirm it under Model names. The first group counts those names as confirmed; the second shows what the check answers before anyone has.</p>
      <Counts rows={SUMMARY} />
      <details className="full-test">
        <summary>Full test details</summary>
        <h4>How units were matched to recalls by model name</h4>
        <Counts rows={MODEL_NAMES} />
        <h4>Every unit the check answered differently</h4>
        {TESTS.map(([m, title]) => <Differ key={title} m={m} title={title} />)}
      </details>
    </>
  );
}

function Sample() {
  const [r] = useCall("results");
  const s = r?.sample;
  if (!s) return null;
  return (
    <>
      <h3>On this sample hospital</h3>
      <p>We placed <b>{sum(s.tally.yes)}</b> of the sample's units on recalls' lists. The check found <b>{s.tally.yes.yes}</b>{s.tally.yes.check ? <>, sent <b>{s.tally.yes.check}</b> to a person</> : null} and called <b>{s.tally.yes.no}</b> clear{s.tally.yes.waiting ? <>; <b>{s.tally.yes.waiting}</b> wait for a model's name</> : null}.</p>
      <p>We placed {sum(s.tally.no)} just off a list: {s.tally.no.no} came back clear{s.tally.no.check ? `, ${s.tally.no.check} went to a person` : ""}{s.tally.no.yes ? `, ${s.tally.no.yes} came back affected` : ""}{s.tally.no.waiting ? `, ${s.tally.no.waiting} wait for a model's name` : ""}.</p>
      <p>We placed {sum(s.tally.check)} where the recall's text can't decide a unit: {s.tally.check.check} went to a person{s.tally.check.yes ? `, ${s.tally.check.yes} came back affected` : ""}{s.tally.check.no ? `, ${s.tally.check.no} came back clear` : ""}{s.tally.check.waiting ? `, ${s.tally.check.waiting} wait for a model's name` : ""}.</p>
      {s.differ.length > 0 && (
        <details>
          <summary>Where the check and the sample differ ({s.differ.length})</summary>
          {s.differ.map((d) => (
            <article key={d.unit.id + d.recall} className="differ">
              <p><Unit unit={d.unit} /></p>
              <p className="small">We placed it as "{ANSWER[d.expect]}" ({d.how}). The check said "{ANSWER[d.got]}" from recall {d.recall}.</p>
              <Verdict answer={d.got} quote={d.quote} id={d.unit.serial} />
            </article>
          ))}
        </details>
      )}
    </>
  );
}

export function Accuracy({ home }) {
  return (
    <section className="accuracy tested">
      <h2 className="headline">{now.named.yes} found, {now.named.check} sent to a person, {now.named.no} missed of {count(now.named.all, "recalled unit")}.<br />{now.unnamed.yes} of {count(now.unnamed.all, "clear unit")} called affected.</h2>
      <p className="lead">Tested on {count(fresh.recalls, "FDA recall")} drawn at random from the past year ({count(fresh.units, "unit")}). Of the {count(now.unnamed.all, "clear unit")}, which no recall names, {now.unnamed.check} went to a person for review. Before anyone confirms a model name, the check finds {now.alone.yes} of the {now.alone.all} recalled units and {now.alone.waiting} wait for the name.</p>
      <p className="lead">The first test on these recalls, {date(fresh.on)}, found {fresh.named.yes}, sent {fresh.named.check} to a person and missed {fresh.named.no}. The check now finds two fewer on purpose: an Alinity serial the recall lists only for “Software versions 3.6.1 and lower” and a Philips serial listed for “SW version R11.1 and R12.1” now go to a person, because an equipment list doesn't say which software a unit runs.</p>
      <Fresh />
      {home?.setup?.ready && home.setup.sample && <Sample />}
    </section>
  );
}
