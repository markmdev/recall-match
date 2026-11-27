import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useEffect, useState } from "react";
import { call, useCall } from "./api.js";
import { count } from "./parts.jsx";

// What the app reads of a unit, and the words a list's own field for it is likely to carry.
const FIELDS = [
  ["serial", "Serial or lot number", /serial|lot/i, true],
  ["model", "Model", /model/i, true],
  ["maker", "Maker", /maker|manufacturer|make\b|brand/i, true],
  ["type", "Kind of device", /device type|category|kind/i],
  ["where", "Where it is", /location|ward|room|site/i],
  ["owner", "Who owns it", /owner|department/i],
  ["tag", "Asset tag", /tag|asset n/i],
];

const Pick = ({ label, value, onChange, options, none }) => (
  <label className="field">
    <span>{label}</span>
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  </label>
);

/** A hospital's own list: which list in Assets, which fields hold what, and where the tasks go. */
export function Own({ onDone, onCancel }) {
  const [lists, listsError] = useCall("own.lists");
  const [projects] = useCall("own.projects");
  const [schema, setSchema] = useState("");
  const [types, setTypes] = useState(null);
  const [type, setType] = useState("");
  const [fields, setFields] = useState(null);
  const [picked, setPicked] = useState({});
  const [project, setProject] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    setTypes(null); setType("");
    if (schema) call("own.types", { schemaId: schema }).then(setTypes);
  }, [schema]);
  useEffect(() => {
    setFields(null); setPicked({});
    if (!type) return;
    call("own.fields", { typeId: type }).then((found) => {
      setFields(found);
      setPicked(Object.fromEntries(FIELDS.map(([key, , likely]) => [key, found.find((f) => likely.test(f.name))?.id ?? ""])));
    });
  }, [type]);

  if (listsError) return <p className="problem">{listsError}</p>;
  if (!lists) return <Spinner />;
  const ready = schema && type && picked.serial && picked.model && picked.maker && project;
  const use = async () => {
    setBusy(true);
    const answer = await call("own.use", {
      schema: lists.find((l) => l.id === schema), type: types.find((t) => t.id === type),
      fields: Object.fromEntries(Object.entries(picked).filter(([, id]) => id)), project: projects.find((p) => p.id === project),
    }).catch((error) => ({ problem: String(error?.message ?? error) }));
    setBusy(false);
    if (answer.problem) setProblem(answer.problem); else onDone();
  };
  return (
    <div className="own">
      <h3>Check your own list</h3>
      <p>Point the app at the equipment list you keep in Assets. It reads the list and changes nothing in it. Each unit a recall names gets a request in the service project you choose, of a request type the app adds to it, "Device recall".</p>
      <Pick label="The list in Assets" value={schema} onChange={setSchema} none="Choose a list" options={lists.map((l) => ({ id: l.id, label: `${l.name} (${count(l.units, "object")})` }))} />
      {schema && (types
        ? <Pick label="Which of its types are your devices? The types under it come with it." value={type} onChange={setType} none="Choose a type" options={types.map((t) => ({ id: t.id, label: " ".repeat(t.depth) + t.name }))} />
        : <Spinner size="small" />)}
      {type && (fields ? (
        <div className="fields">
          {FIELDS.map(([key, label, , needed]) => (
            <Pick key={key} label={label + (needed ? "" : " (if the list has it)")} value={picked[key] ?? ""} onChange={(id) => setPicked({ ...picked, [key]: id })} none={needed ? "Choose a field" : "Not on the list"} options={fields.map((f) => ({ id: f.id, label: f.name }))} />
          ))}
        </div>
      ) : <Spinner size="small" />)}
      {type && fields && <Pick label="The service project for the tasks" value={project} onChange={setProject} none="Choose a project" options={(projects ?? []).filter((p) => !p.problem).map((p) => ({ id: p.id, label: `${p.name} (${p.key})` }))} />}
      <p className="row">
        <Button appearance="primary" isDisabled={!ready} isLoading={busy} onClick={use}>Check this list</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </p>
      {problem && <p className="problem">{problem}</p>}
    </div>
  );
}
