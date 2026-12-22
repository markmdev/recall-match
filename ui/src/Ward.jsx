import SectionMessage, { SectionMessageAction } from "@atlaskit/section-message";
import React from "react";
import { notices } from "./alike.js";
import { useCall } from "./api.js";
import { Asks, whole } from "./parts.jsx";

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
          {notices(u.recalls).map((n) => (
            <div key={n.event + n.devices[0].numbers[0]} className="ward-recall">
              {n.devices.map((d) => <p key={d.numbers[0]}><b>{d.name}</b> · {whole(d.numbers.join(", "))}</p>)}
              {n.action && (
                <details open>
                  <summary>What the maker asks for</summary>
                  <p className="asks"><Asks action={n.action} /></p>
                </details>
              )}
            </div>
          ))}
        </SectionMessage>
      ))}
    </div>
  );
}
