import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const verdict = v.union(v.literal("confirmed"), v.literal("contradicted"), v.literal("imprecise"), v.literal("unverifiable"));

/** Outcome of checking one claim against open sources. */
export const result = v.object({
  quote: v.string(), // verbatim piece of the line, highlighted in the feed
  claim: v.string(),
  verdict,
  actual: v.string(), // what the sources say
  explanation: v.string(),
  questions: v.array(v.string()),
  sources: v.array(v.object({ title: v.string(), url: v.string() })),
  // Short values for the v2 card headline "said → found" (e.g. "1%" → "4%"). Optional: older checks have none.
  said: v.optional(v.string()),
  found: v.optional(v.string()),
  topic: v.optional(v.string()),
});

export default defineSchema({
  meetings: defineTable({
    title: v.string(),
    startedAt: v.number(),
    participants: v.array(v.object({ id: v.string(), name: v.string(), role: v.string() })),
  }),

  // Lines are stored after the guardrails: personal data replaced with tags, profanity hidden.
  utterances: defineTable({
    meetingId: v.id("meetings"),
    speaker: v.string(),
    text: v.string(),
    at: v.number(), // seconds since the meeting started
    guards: v.array(v.object({ kind: v.string(), text: v.string() })),
  }).index("by_meeting", ["meetingId"]),

  cards: defineTable({
    meetingId: v.id("meetings"),
    utteranceId: v.id("utterances"),
    speaker: v.string(),
    status: v.union(v.literal("checking"), v.literal("done"), v.literal("failed")),
    result: v.optional(result),
    seconds: v.optional(v.number()), // how long the check took
    cached: v.optional(v.boolean()),
  }).index("by_meeting", ["meetingId"]),

  // Cache of checks by line text: a repeated demo run spends no requests and gives the same outcome.
  // result = null means the line had no claim to check.
  checks: defineTable({ key: v.string(), result: v.union(result, v.null()) }).index("by_key", ["key"]),
});
