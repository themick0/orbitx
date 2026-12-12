// POST /transcribe turns an audio fragment into text with ElevenLabs Scribe (speech to text).
// The ElevenLabs key lives only here, in the Convex environment variables; the page never sees it.
// DEMO: the address is open to anyone who knows it; the only protection is the fragment size limit.
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
const MAX_BYTES = 4 * 1024 * 1024;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const http = httpRouter();

http.route({
  path: "/transcribe",
  method: "POST",
  handler: httpAction(async (_ctx, request) => {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) return json({ error: "ELEVENLABS_API_KEY is not set" }, 500);
    const audio = await request.blob();
    if (!audio.size) return json({ error: "Empty fragment" }, 400);
    if (audio.size > MAX_BYTES) return json({ error: "Fragment is too large" }, 413);

    const type = request.headers.get("Content-Type") ?? "audio/mpeg";
    const form = new FormData();
    form.append("model_id", "scribe_v1");
    form.append("language_code", new URL(request.url).searchParams.get("lang") ?? "en");
    form.append("tag_audio_events", "false");
    form.append("file", new Blob([await audio.arrayBuffer()], { type }), type.includes("webm") ? "clip.webm" : type.includes("mp4") ? "clip.mp4" : "clip.mp3");

    const started = Date.now();
    const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form });
    if (!res.ok) {
      console.error("ElevenLabs:", res.status, (await res.text()).slice(0, 300));
      return json({ error: `ElevenLabs responded with ${res.status}` }, 502);
    }
    const body = (await res.json()) as { text?: string };
    return json({ text: (body.text ?? "").trim(), ms: Date.now() - started });
  }),
});

http.route({ path: "/transcribe", method: "OPTIONS", handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })) });

export default http;
