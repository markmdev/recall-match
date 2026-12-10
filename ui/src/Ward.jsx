import SectionMessage, { SectionMessageAction } from "@atlaskit/section-message";
import React from "react";
import { useCall } from "./api.js";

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
      {answer.units.map((u, n) => (
        <SectionMessage key={n} appearance="error" title="A Class I FDA recall, the most serious kind, names this unit's model.">
          <p><b>Call Clinical Engineering before you use it.</b></p>
          <p>{u.named ? <>{u.named}, the unit this request names.</> : "The unit picked in this request."}</p>
          {u.recalls.map((r) => (
            <div key={r.number} className="ward-recall">
              <p><b>{r.number}</b> · {cut(r.product, 70)}</p>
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
