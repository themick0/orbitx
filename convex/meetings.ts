// A meeting: start it, add a line, serve the feed. The window subscribes to feed and redraws itself.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { apply } from "./guardrails";

const MAX_TEXT = 700;

export const start = mutation({
  args: {
    title: v.string(),
    participants: v.array(v.object({ id: v.string(), name: v.string(), role: v.string() })),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("meetings", { title: args.title.slice(0, 120), startedAt: Date.now(), participants: args.participants.slice(0, 12) });
  },
});

export const feed = query({
  args: { meetingId: v.id("meetings") },
  handler: async (ctx, { meetingId }) => {
    const meeting = await ctx.db.get(meetingId);
    if (!meeting) return null;
    const utterances = await ctx.db.query("utterances").withIndex("by_meeting", (q) => q.eq("meetingId", meetingId)).collect();
    const cards = await ctx.db.query("cards").withIndex("by_meeting", (q) => q.eq("meetingId", meetingId)).collect();
    return { meeting, utterances, cards };
  },
});

/** Cache key of a check: the text without case, punctuation and extra spaces. Bump the prefix when the prompt changes. */
const cacheKey = (text: string) => "v4 " + text.toLowerCase().replace(/[^\p{L}\p{N}<>_]+/gu, " ").trim();

/**
 * A line was spoken (or typed). The order is:
 * guardrails → store the cleaned text → if allowed, send it to be checked against open sources.
 */
export const say = mutation({
  args: { meetingId: v.id("meetings"), speaker: v.string(), text: v.string(), at: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get(args.meetingId);
    if (!meeting) throw new Error("Meeting not found");
    const raw = args.text.trim().slice(0, MAX_TEXT);
    if (!raw) return null;

    const guarded = apply(raw);
    const utteranceId = await ctx.db.insert("utterances", {
      meetingId: args.meetingId,
      speaker: args.speaker.slice(0, 40),
      text: guarded.text,
      at: args.at ?? (Date.now() - meeting.startedAt) / 1000,
      guards: guarded.guards,
    });

    // Questions and very short lines are not checked: there is nothing to verify in them.
    const words = guarded.text.split(/\s+/).length;
    if (!guarded.check || words < 4 || /\?\s*$/.test(guarded.text)) return utteranceId;

    const card = { meetingId: args.meetingId, utteranceId, speaker: args.speaker.slice(0, 40) };
    const key = cacheKey(guarded.text);
    const hit = await ctx.db.query("checks").withIndex("by_key", (q) => q.eq("key", key)).first();
    if (hit) {
      if (hit.result) await ctx.db.insert("cards", { ...card, status: "done", result: hit.result, cached: true });
      return utteranceId;
    }
    const cardId = await ctx.db.insert("cards", { ...card, status: "checking" });
    await ctx.scheduler.runAfter(0, internal.check.run, { cardId, key, text: guarded.text });
    return utteranceId;
  },
});
