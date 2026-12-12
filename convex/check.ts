// Checks a line against open sources with Exa (https://exa.ai): one request to /answer finds the claim
// in the line, searches for sources and returns a verdict with questions in the given schema.
// Only text that has passed the guardrails gets here; the answer goes through scrub() before it is stored.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { scrub } from "./guardrails";
import { result as resultValidator } from "./schema";

const TIMEOUT_MS = 45_000;

const OUTPUT_SCHEMA = {
  type: "object",
  required: ["hasClaim", "quote", "claim", "verdict", "actual", "explanation", "questions"],
  properties: {
    hasClaim: { type: "boolean", description: "Whether the line contains a claim that can be checked against open sources" },
    quote: { type: "string", description: "Verbatim fragment of the line that carries the claim, character for character" },
    claim: { type: "string", description: "The claim in one sentence" },
    verdict: { type: "string", enum: ["confirmed", "contradicted", "imprecise", "unverifiable"] },
    actual: { type: "string", description: "What the sources say: one or two short sentences with figures" },
    explanation: { type: "string", description: "Short explanation of the discrepancy; empty if confirmed" },
    questions: { type: "array", items: { type: "string" }, description: "One or two questions for the speaker; empty if confirmed" },
    said: { type: "string", description: "The value the speaker stated, as short as possible: a figure, year or name, e.g. '1%', '2010', '$27B'" },
    found: { type: "string", description: "The matching value from the sources in the same form, e.g. '4%', '2015', '$60.9B'; empty if unverifiable" },
    topic: { type: "string", description: "What the value is about, two to four words, e.g. 'Max GDPR fine'" },
  },
};

function prompt(text: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `You check a line spoken at a business meeting against open sources. Today is ${today}.`,
    `Line: "${text}"`,
    "Find the main claim in the line that can be checked against open sources: a figure, a date, an event, a fact about a company, a market or a law.",
    "Rules:",
    "- hasClaim=false if there is no such claim: an opinion, a plan, a housekeeping remark.",
    "- hasClaim=false also when the line only passes on contact details or logistics.",
    "- confirmed: sources agree. A figure that matches after ordinary rounding is confirmed, not imprecise.",
    "- contradicted: sources say otherwise: a wrong year or date, or a figure that is off by more than about 10%.",
    "- imprecise: only when the figure is within about 10% of what sources say, or the wording is loosely right.",
    "- unverifiable: the claim is about something open sources cannot settle: the speaker's own company, or an unnamed party such as \"our competitor\" or \"a client\". Do not guess who is meant. Also use it when no sources were found.",
    "- quote: the shortest fragment of the line that states the claim itself (not the whole line); copy it verbatim.",
    "- Tags such as <PHONE_1> are hidden personal data; do not try to reveal them.",
    "- explanation: what exactly differs and by how much; do not repeat actual.",
    "- questions: what is worth asking the speaker, brief and businesslike.",
    "- said / found: only the bare value, at most 12 characters each, in the same unit so they can be compared side by side.",
    "Write in English, no markdown.",
  ].join("\n");
}

const short = (value: string | undefined, max: number) => scrub((value ?? "").trim()).slice(0, max);

type Answer = { hasClaim: boolean; quote: string; claim: string; verdict: string; actual: string; explanation: string; questions: string[]; said?: string; found?: string; topic?: string };

async function askExa(text: string) {
  const key = process.env.EXA_API_KEY;
  if (!key) throw new Error("EXA_API_KEY is not set");
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.exa.ai/answer", {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ query: prompt(text), text: false, outputSchema: OUTPUT_SCHEMA }),
      signal: abort.signal,
    });
    if (!res.ok) throw new Error(`Exa responded with ${res.status}`);
    const body = (await res.json()) as { answer: Answer | string; citations?: { title?: string; url?: string }[] };
    const answer: Answer = typeof body.answer === "string" ? JSON.parse(body.answer) : body.answer;
    if (!answer?.hasClaim || !answer.claim) return null;
    const sources = (body.citations ?? [])
      .filter((c) => c.url)
      .slice(0, 4)
      .map((c) => ({ title: (c.title || new URL(c.url!).hostname).slice(0, 120), url: c.url! }));
    let verdict = ["confirmed", "contradicted", "imprecise", "unverifiable"].includes(answer.verdict) ? answer.verdict : "unverifiable";
    // No evidence, no red card: code decides, not the model. A "wrong" verdict without a single source is downgraded.
    if ((verdict === "contradicted" || verdict === "imprecise") && sources.length === 0) verdict = "unverifiable";
    return {
      quote: text.toLowerCase().includes((answer.quote ?? "").toLowerCase()) ? answer.quote ?? "" : "",
      claim: scrub(answer.claim),
      verdict: verdict as "confirmed" | "contradicted" | "imprecise" | "unverifiable",
      actual: scrub(answer.actual ?? ""),
      explanation: scrub(answer.explanation ?? ""),
      questions: verdict === "confirmed" || verdict === "unverifiable" ? [] : (answer.questions ?? []).slice(0, 2).map(scrub),
      said: short(answer.said, 16),
      found: verdict === "unverifiable" ? "" : short(answer.found, 16),
      topic: short(answer.topic, 40),
      sources,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const run = internalAction({
  args: { cardId: v.id("cards"), key: v.string(), text: v.string() },
  handler: async (ctx, { cardId, key, text }) => {
    const started = Date.now();
    try {
      const result = await askExa(text);
      await ctx.runMutation(internal.check.finish, { cardId, key, result, seconds: Math.round((Date.now() - started) / 1000) });
    } catch (error) {
      console.error("Check failed:", error);
      await ctx.runMutation(internal.check.fail, { cardId });
    }
  },
});

export const finish = internalMutation({
  args: { cardId: v.id("cards"), key: v.string(), result: v.union(resultValidator, v.null()), seconds: v.number() },
  handler: async (ctx, { cardId, key, result, seconds }) => {
    const cached = await ctx.db.query("checks").withIndex("by_key", (q) => q.eq("key", key)).first();
    if (!cached) await ctx.db.insert("checks", { key, result });
    if (!(await ctx.db.get(cardId))) return;
    if (result) await ctx.db.patch(cardId, { status: "done", result, seconds });
    else await ctx.db.delete(cardId); // nothing to check after all
  },
});

export const fail = internalMutation({
  args: { cardId: v.id("cards") },
  handler: async (ctx, { cardId }) => {
    if (await ctx.db.get(cardId)) await ctx.db.patch(cardId, { status: "failed" });
  },
});
