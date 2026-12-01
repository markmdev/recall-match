import firstRun from "../../measure/fresh-result.json";
import secondRun from "../../measure/fresh-2-result.json";

function counted(result, on) {
  const n = (label, answer) => result.tally[`${label} ${answer}`] ?? 0;
  const row = (label) => ({ all: n(label, "yes") + n(label, "check") + n(label, "no"), yes: n(label, "yes"), check: n(label, "check"), no: n(label, "no") });
  const l = (what) => result.linking[what] ?? 0;
  const reach = (should) => ({ exact: l(`${should}, exact`), person: l(`${should}, named by a person`), none: l(`${should}, none`) });
  const links = reach("should link"), strays = reach("should not link");
  return {
    on,
    recalls: result.recalls,
    units: result.devices,
    named: row("yes"),
    unnamed: row("no"),
    open: row("check"),
    links: { ...links, all: links.exact + links.person + links.none },
    strays: { ...strays, all: strays.exact + strays.person + strays.none },
    differ: result.wrong.filter((w) => w.answer !== w.expect),
  };
}

export const fresh = counted(secondRun, "2026-12-01");
export const first = counted(firstRun, "2026-11-27");
