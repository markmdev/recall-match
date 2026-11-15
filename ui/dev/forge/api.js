// The weekly check's one outside call goes to the FDA's public server, as it does on Forge.
export const fetch = (url) => globalThis.fetch(url);
