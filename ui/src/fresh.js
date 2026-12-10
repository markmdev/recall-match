import firstRun from "../../measure/fresh-result.json";
import secondRun from "../../measure/fresh-2-result.json";
import firstAlone from "../../measure/fresh-unconfirmed.json";
import secondAlone from "../../measure/fresh-2-unconfirmed.json";
import latest from "../../measure/latest.json";

/** A tally's counts for one label: how many units, and how many got each answer ("waiting": its name wasn't confirmed). */
function row(tally, label) {
  const n = (answer) => tally[`${label} ${answer}`] ?? 0;
  return { all: n("yes") + n("check") + n("waiting") + n("no"), yes: n("yes"), check: n("check"), waiting: n("waiting"), no: n("no") };
}

/**
 * One run on a fresh set. Its main tally counts a model name as a person would answer it under Model names (from the
 * set's labels); `alone` is the same run with no name confirmed, where a unit whose name waits for a person has no
 * answer yet. A first run's `alone` is its replay on its own commit, kept beside its frozen result in `<set>-unconfirmed.json`.
 */
function counted(result, on, unconfirmed) {
  const l = (what) => result.linking[what] ?? 0;
  const reach = (should) => ({ exact: l(`${should}, exact`), person: l(`${should}, named by a person`), none: l(`${should}, none`) });
  const links = reach("should link"), strays = reach("should not link");
  return {
    on,
    recalls: result.recalls,
    units: result.devices,
    named: row(result.tally, "yes"),
    unnamed: row(result.tally, "no"),
    open: row(result.tally, "check"),
    alone: row(unconfirmed.tally, "yes"),
    links: { ...links, all: links.exact + links.person + links.none },
    strays: { ...strays, all: strays.exact + strays.person + strays.none },
    differ: result.wrong.filter((w) => w.answer !== w.expect),
  };
}

/** The first run on the set of 1 December, the first run on the set of 27 November, and this build on the set of 1 December. */
export const fresh = counted(secondRun, "2026-12-01", secondAlone);
export const first = counted(firstRun, "2026-11-27", firstAlone);
export const now = counted(latest["fresh-2"].confirmed, null, latest["fresh-2"].unconfirmed);
