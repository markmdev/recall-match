// The hospital's equipment list in Assets: making the sample's list and adding its units, finding a list the
// hospital already has, and reading a list's units.
import { each, rest } from "./http.js";

export async function workspace(client) {
  const found = await rest(client, "GET", "/rest/servicedeskapi/assets/workspace");
  const id = found?.values?.[0]?.workspaceId;
  if (!id) throw new Error("This site has no Assets workspace.");
  return id;
}

const root = (workspaceId) => `/jsm/assets/workspace/${workspaceId}/v1`;

// What the app reads of a unit, and the name each has as an attribute of the sample's "Device" type.
export const FIELDS = { tag: "Asset tag", type: "Device type", maker: "Maker", model: "Model", serial: "Serial number", where: "Location", owner: "Owner" };

/**
 * Makes an Assets list with a "Device" type. Only a person who administers Assets can, so `client` is the person
 * who pressed the button. Returns { workspaceId, schemaId, schemaKey, typeId, attributes: { name, tag, ... } }.
 */
export async function makeList(client, name) {
  const workspaceId = await workspace(client), at = root(workspaceId);
  const icons = await rest(client, "GET", `${at}/icon/global`);
  const schemaKey = "RM" + Date.now().toString(36).slice(-4).toUpperCase();
  // Assets goes on deleting a list for some seconds after it says it has, and until then its name is taken.
  let schema;
  for (let tries = 0; !schema; tries++) {
    schema = await rest(client, "POST", `${at}/objectschema/create`, { name, objectSchemaKey: schemaKey, description: "Made by Recall Match's \"Load a sample hospital\". Safe to delete." })
      .catch(async (error) => { if (error.status !== 400 || !/unique/i.test(error.message) || tries === 4) throw error; await new Promise((done) => setTimeout(done, 3000)); });
  }
  const type = await rest(client, "POST", `${at}/objecttype/create`, { name: "Device", objectSchemaId: String(schema.id), iconId: String(icons?.[0]?.id ?? 1) });
  const attributes = {};
  for (const [field, title] of Object.entries(FIELDS)) attributes[field] = String((await rest(client, "POST", `${at}/objecttypeattribute/${type.id}`, { name: title, type: 0, defaultTypeId: 0 })).id);
  const all = await rest(client, "GET", `${at}/objecttype/${type.id}/attributes`);
  attributes.name = String(all.find((a) => a.name === "Name").id);
  return { workspaceId, schemaId: String(schema.id), schemaKey, typeId: String(type.id), typeName: type.name, attributes };
}

/** Adds units to a list. Returns how many were added. */
export async function addUnits(client, list, units) {
  const at = root(list.workspaceId), value = (id, v) => ({ objectTypeAttributeId: id, objectAttributeValues: [{ value: String(v) }] });
  const made = await each(units, 8, (u) => rest(client, "POST", `${at}/object/create`, {
    objectTypeId: list.typeId,
    attributes: [value(list.attributes.name, `${u.type}, ${u.where}`), ...Object.keys(FIELDS).filter((f) => u[f]).map((f) => value(list.attributes[f], u[f]))],
  }).then(() => true, (error) => { console.error("unit not added", u.tag, error.message); return false; }));
  return made.filter(Boolean).length;
}

/** The lists the site has: [{ id, name, units }]. */
export async function lists(client) {
  const found = await rest(client, "GET", `${root(await workspace(client))}/objectschema/list?maxResults=100`);
  return (found.values ?? []).map((s) => ({ id: String(s.id), name: s.displayName ?? s.name, units: s.objectCount ?? 0 }));
}

/** A list's types, each after its parent: [{ id, name, key, depth }]. key is the name a search knows the type by. */
export async function typesOf(client, schemaId) {
  const flat = await rest(client, "GET", `${root(await workspace(client))}/objectschema/${schemaId}/objecttypes/flat`);
  const out = [];
  const under = (parent, depth) => {
    for (const t of flat.filter((x) => String(x.parentObjectTypeId ?? "") === parent).sort((x, y) => (x.position ?? 0) - (y.position ?? 0))) {
      out.push({ id: String(t.id), name: t.displayName ?? t.name, key: t.name, depth });
      under(String(t.id), depth + 1);
    }
  };
  under("", 0);
  return out;
}

/** The fields of a type that can hold a serial, a model or a place: its text fields and its links to other objects. */
export async function fieldsOf(client, typeId) {
  const all = await rest(client, "GET", `${root(await workspace(client))}/objecttype/${typeId}/attributes`);
  return all.filter((a) => (a.type === 1 || (a.type === 0 && [0, 9, 10].includes(a.defaultType?.id))) && !["Key", "Created", "Updated"].includes(a.name))
    .map((a) => ({ id: String(a.id), name: a.displayName ?? a.name }));
}

/**
 * Every unit of a list's type and of the types under it: [{ id, key, tag, type, maker, model, serial, where, owner }].
 * A search answers 100 at a time. A unit with no "type" field is called by its type in Assets, and one with no tag
 * by its key.
 */
export async function readUnits(client, list) {
  const at = root(list.workspaceId), byId = Object.fromEntries(Object.entries(list.attributes).filter(([, id]) => id).map(([field, id]) => [id, field]));
  const units = [];
  for (let start = 0; ; start += 100) {
    const page = await rest(client, "POST", `${at}/object/aql?startAt=${start}&maxResults=100&includeAttributes=true`, { qlQuery: `objectSchemaId = ${list.schemaId} AND objectType IN objectTypeAndChildren("${list.typeName.replaceAll('"', '\\"')}")` });
    for (const o of page.values ?? []) {
      const unit = { id: String(o.id), key: o.objectKey, tag: "", type: "", maker: "", model: "", serial: "", where: "", owner: "" };
      for (const a of o.attributes ?? []) {
        const field = byId[String(a.objectTypeAttributeId)], value = a.objectAttributeValues?.[0];
        if (field && field !== "name") unit[field] = String(value?.displayValue ?? value?.value ?? "");
      }
      unit.type ||= o.objectType?.displayName ?? o.objectType?.name ?? "";
      unit.tag ||= o.objectKey;
      units.push(unit);
    }
    if ((page.values ?? []).length < 100) return units;
  }
}

export const removeList = (client, list) => rest(client, "DELETE", `${root(list.workspaceId)}/objectschema/${list.schemaId}`);
