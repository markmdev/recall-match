// A graph that takes everything and keeps nothing.
export const graph = { setObjects: async ({ objects }) => ({ success: true, results: { accepted: objects.map((o) => ({ entityId: { id: o.id } })) } }), deleteObjectsByExternalId: async () => ({ success: true }) };
