const kept = new Map();
export const kvs = { get: async (key) => structuredClone(kept.get(key)), set: async (key, value) => void kept.set(key, structuredClone(value)), delete: async (key) => void kept.delete(key) };
