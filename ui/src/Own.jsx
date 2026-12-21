import Button from "@atlaskit/button/new";
import Spinner from "@atlaskit/spinner";
import React, { useEffect, useState } from "react";
import { call, useCall } from "./api.js";
import { count } from "./parts.jsx";

// WHY: each pattern holds the words a list's own field for that fact is likely to carry, so most fields pick themselves.
const FIELDS = [
  ["serial", "Serial or lot number", /serial|lot/i, true],
  ["model", "Model", /model/i, true],
  ["maker", "Manufacturer", /maker|manufacturer|make\b|brand/i, true],
  ["type", "Device type", /device type|category|kind/i],
  ["where", "Location", /location|ward|room|site/i],
  ["owner", "Owner", /owner|department/i],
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

// WHY: an answer from Assets is kept beside the choice it was asked for, so what shows, and what is sent, is only
// ever the answer for the choice made now. A late answer for an earlier choice is dropped.
function useChoices(name, payload, of) {
  const [got, setGot] = useState(null);
  useEffect(() => {
    if (!of) return;
    let live = true;
    const failed = (problem) => live && setGot({ of, problem });
    call(name, payload).then((list) => (list?.problem ? failed(list.problem) : live && setGot({ of, list })), (error) => failed(String(error?.message ?? error)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, of]);
  return got?.of === of ? got : null;
}

export function Own({ onDone, onCancel }) {
  const [lists, listsError] = useCall("own.lists");
  const [projects, projectsError] = useCall("own.projects");
  const [schema, setSchema] = useState("");
  const [type, setType] = useState("");
  const [picked, setPicked] = useState({});
  const [project, setProject] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const types = useChoices("own.types", { schemaId: schema }, schema), fields = useChoices("own.fields", { typeId: type }, type);

  useEffect(() => {
    if (fields?.list) setPicked({ of: fields.of, ids: Object.fromEntries(FIELDS.map(([key, , likely]) => [key, fields.list.find((f) => likely.test(f.name))?.id ?? ""])) });
  }, [fields]);
  // WHY: the fields picked are kept beside the type they came from. A pick made under another type is no pick.
  const mine = fields?.list && picked.of === type ? picked.ids : null;

  const ready = lists && types?.list && mine?.serial && mine.model && mine.maker && project && projects;
  const use = async () => {
    setBusy(true);
    setProblem(null);
    const answer = await call("own.use", {
      schema: lists.find((l) => l.id === schema), type: types.list.find((t) => t.id === type),
      fields: Object.fromEntries(Object.entries(mine).filter(([, id]) => id)), project: projects.find((p) => p.id === project),
    }).catch((error) => ({ problem: String(error?.message ?? error) }));
    setBusy(false);
    if (answer.problem) setProblem(answer.problem); else onDone();
  };
  return (
    <div className="own">
      <h3>Check your own list</h3>
      <p className="lead">Choose the equipment list you keep in Assets. Recall Match reads it and changes nothing in it. Each unit a recall names gets a "Device recall" request in the service space you choose.</p>
      {listsError ? <p className="problem" role="alert">Your lists in Assets couldn't be read: {listsError}</p> : !lists ? <Spinner /> : (
        <>
          <Pick label="Equipment list in Assets" value={schema} onChange={(id) => { setSchema(id); setType(""); }} none="Choose a list" options={lists.map((l) => ({ id: l.id, label: `${l.name} (${count(l.units, "object")})` }))} />
          {schema && (types?.problem
            ? <p className="problem" role="alert">This list's object types couldn't be read: {types.problem} Choose the list again to retry.</p>
            : types
            ? <Pick label="Object type that holds your devices (its child types are included)" value={type} onChange={setType} none="Choose a type" options={types.list.map((t) => ({ id: t.id, label: " ".repeat(t.depth) + t.name }))} />
            : <Spinner size="small" />)}
          {type && types?.list && (fields?.problem
            ? <p className="problem" role="alert">This type's fields couldn't be read: {fields.problem} Choose the type again to retry.</p>
            : mine ? (
              <div className="fields">
                {FIELDS.map(([key, label, , needed]) => (
                  <Pick key={key} label={label + (needed ? "" : " (optional)")} value={mine[key] ?? ""} onChange={(id) => setPicked({ of: type, ids: { ...mine, [key]: id } })} none={needed ? "Choose a field" : "Not on the list"} options={fields.list.map((f) => ({ id: f.id, label: f.name }))} />
                ))}
              </div>
            ) : <Spinner size="small" />)}
          {mine && (projectsError
            ? <p className="problem" role="alert">Your service spaces couldn't be read: {projectsError}</p>
            : projects
            ? <Pick label="Service space for the requests" value={project} onChange={setProject} none="Choose a space" options={projects.filter((p) => !p.problem).map((p) => ({ id: p.id, label: `${p.name} (${p.key})` }))} />
            : <Spinner size="small" />)}
        </>
      )}
      <p className="row">
        <Button appearance="primary" isDisabled={!ready} isLoading={busy} onClick={use}>Check this list</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </p>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
