// Atlassian's hosted model reads a recall's lot and serial text where code says it can't. Every call is billed to
// the app's maker, so the app counts what it has used on this site and stops itself at a limit. A recall it does
// not read is no worse off than before: its model's units go to a person.
import { fetch } from "@forge/api";
import { kvs } from "@forge/kvs";
import { chat } from "@forge/llm";
import { reading, request } from "../matcher/reading.js";

// The switch for every site at once: set it to false and deploy, and no site calls the model again. A deploy
// that changes nothing else reaches every site without its admin.
const ON = true;
const MODEL = "claude-sonnet-5";
// Atlassian's price list doesn't name this model. Its usage page charged the first calls (15 Nov 2026) at 20
// credits for a million tokens: $2 for a million tokens in, $10 for a million out.
const USD_PER_TOKEN_IN = 2 / 1e6, USD_PER_TOKEN_OUT = 10 / 1e6;
const MOST_OUT = 12000;                                                // tokens an answer may take
// A text longer than this has its long lists shortened, so the answer fits: a list of serials comes back about
// as long as it went in, at up to a token for every two characters.
const WHOLE = 20000;
export const LIMIT_USD = 2;                                            // for one site, for good
const LEDGER = "https://recall-match-ledger.markmorgan-dev.workers.dev";

async function ledger(path, body) {
  const response = await fetch(LEDGER + path, { method: "POST", headers: { authorization: `Bearer ${process.env.LEDGER_KEY}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`the ledger answered ${response.status}`);
  return response.json();
}

/** What the app has used on this site: { usd, read, asked, stopped, ledger }. */
export const used = async () => (await kvs.get("ai")) ?? { usd: 0, read: 0, asked: 0, stopped: false };

/**
 * recall: { number, code, desc }. Returns { asked, reading }. asked: the model answered, and was paid for it.
 * reading is null when the app may not spend on this recall, the call fails, or the answer holds no reading.
 * Before a call the app assumes the most it could cost (a token is never shorter than a character), so what it
 * has used can't pass the limit.
 */
export async function readHard(recall) {
  if (!ON) return { asked: false, reading: null };
  const { prompt, short } = request(recall, WHOLE), spent = await used();
  const most = prompt.length * USD_PER_TOKEN_IN + MOST_OUT * USD_PER_TOKEN_OUT;
  if (spent.usd + most > LIMIT_USD) {
    await kvs.set("ai", { ...spent, stopped: true });
    return { asked: false, reading: null };
  }
  const held = await ledger("/hold", { recall: recall.number, most }).catch((error) => {
    console.error("the ledger did not answer for", recall.number, String(error.message ?? error).slice(0, 200));
    return { ok: false, why: "unreachable" };
  });
  if (!held.ok) {
    await kvs.set("ai", { ...spent, ledger: held.why });
    return { asked: false, reading: null };
  }
  let answer;
  try {
    answer = await chat({ model: MODEL, messages: [{ role: "user", content: prompt }], max_completion_tokens: MOST_OUT });
  } catch (error) {
    console.error("the hosted model did not answer for", recall.number, String(error.message ?? error).slice(0, 300));
    return { asked: false, reading: null };
  }
  // An answer with no count of its tokens is counted at the most it could have been.
  const tokensIn = answer.usage?.input_tokens ?? prompt.length, tokensOut = answer.usage?.output_tokens ?? MOST_OUT;
  let made = null, said;
  try {
    const content = answer.choices?.[0]?.message?.content ?? "";
    made = reading(typeof content === "string" ? content : content.map((part) => part.text ?? "").join(""), recall, short);
    said = `${made.products.length} products, ${made.products.reduce((n, p) => n + p.ids.length, 0)} ids, ${made.dropped} not in the text${short ? "" : ", shortened"}`;
  } catch (error) {
    said = `no reading (${String(error.message ?? error).slice(0, 200)}, the answer ended with "${answer.choices?.[0]?.finish_reason}")`;
  }
  console.log(`${recall.number}: ${said}; ${tokensIn} tokens in, ${tokensOut} out`);
  const usd = tokensIn * USD_PER_TOKEN_IN + tokensOut * USD_PER_TOKEN_OUT;
  await ledger("/settle", { hold: held.hold, usd }).catch((error) => console.error("the ledger did not take what", recall.number, "cost", String(error.message ?? error).slice(0, 200)));
  await kvs.set("ai", { ...spent, usd: spent.usd + usd, asked: spent.asked + 1, read: spent.read + (made ? 1 : 0) });
  return { asked: true, reading: made };
}
