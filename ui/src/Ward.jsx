import SectionMessage, { SectionMessageAction } from "@atlaskit/section-message";
import React from "react";
import { useCall } from "./api.js";

const TITLE = {
  yes: "This unit is under a Class I recall, the most serious kind.",
  check: "This unit's model is under a Class I recall, the most serious kind.",
};
const cut = (words, most) => (words.length > most ? words.slice(0, most).replace(/\s+\S*$/, "") + " …" : words);

export function Ward() {
  const [answer, failed, again] = useCall("ward");
  if (failed) {
    return (
      <div className="ward">
        <SectionMessage appearance="warning" title="Recall Match couldn't check this request for recalled units." actions={[<SectionMessageAction key="again" onClick={again}>Check again</SectionMessageAction>]}>
          <p>Until it can, ask Clinical Engineering before you use a unit this request is about.</p>
        </SectionMessage>
      </div>
    );
  }
  if (!answer?.units?.length) return null;
  return (
    <div className="ward">
      {answer.units.map((u) => (
        <SectionMessage key={u.tag} appearance="error" title={TITLE[u.answer]}>
          <p><b>Call Clinical Engineering before you use it.</b></p>
          <p>{[u.tag, u.type || u.model, u.where].filter(Boolean).join(" · ")}{u.serial ? `, serial ${u.serial}` : ""}</p>
          {u.recalls.map((r) => (
            <div key={r.number} className="ward-recall">
              <p><b>{r.number}</b>{u.answer === "yes" && r.answer === "check" ? ", which may name this unit" : ""} · {cut(r.product, 70)}</p>
              {r.action && (
                <details>
                  <summary>What the maker asks for</summary>
                  <p>{cut(r.action.replace(/\s+/g, " "), 280)}</p>
                </details>
              )}
            </div>
          ))}
        </SectionMessage>
      ))}
    </div>
  );
}
