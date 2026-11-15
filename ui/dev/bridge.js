// Stands in for Forge's bridge under `npm run dev`: the page's calls go to dev/server.mjs.
export async function invoke(name, payload) {
  const response = await fetch("/invoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, payload }) });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}
export const view = { theme: { enable: async () => {} }, getContext: async () => ({ siteUrl: "https://example.atlassian.net", accountId: "dev" }) };
export const router = { open: async (url) => window.open(url, "_blank"), navigate: async (url) => window.open(url, "_blank") };
