// A graph that keeps what it takes, and has indexed it at once.
const objects = new Map();
export const graph = {
  objects,
  setObjects: async ({ objects: sent }) => { for (const o of sent) objects.set(o.id, o); return { success: true, results: { accepted: sent.map((o) => ({ entityType: "atlassian:document", entityId: { id: o.id } })) } }; },
  deleteObjectsByExternalId: async ({ externalIds }) => { for (const id of externalIds) objects.delete(id); return { success: true }; },
  getObjectByExternalId: async ({ externalId }) => ({ success: true, object: objects.get(externalId) ?? null }),
  getObjectIndexStatusByExternalId: async ({ externalId }) => ({ success: true, externalId, status: objects.has(externalId) ? "INDEXED" : "NOT_INDEXED", checkedAt: new Date().toISOString() }),
};
