// Voices the demo call script with ElevenLabs: one file per line, each participant has their own voice.
// Run: bun scripts/make-demo-call.ts   (the key comes from .env.local; existing files are not overwritten,
// delete a line's file to voice it again).
import { existsSync } from "node:fs";

const MODEL = "eleven_multilingual_v2";
const dir = new URL("../ui/demo-call/", import.meta.url);
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error("ELEVENLABS_API_KEY is missing: add it to .env.local");

const script = await Bun.file(new URL("lines.json", dir)).json();
const voices = Object.fromEntries(script.participants.map((p: { id: string; voice: string }) => [p.id, p.voice]));

for (const [i, line] of script.lines.entries()) {
  const file = new URL(`${String(i + 1).padStart(2, "0")}.mp3`, dir);
  if (existsSync(file)) continue;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voices[line.who]}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ text: line.say, model_id: MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
  });
  if (!res.ok) throw new Error(`Line ${i + 1}: ElevenLabs responded with ${res.status} ${(await res.text()).slice(0, 200)}`);
  await Bun.write(file, await res.arrayBuffer());
  console.log(`${i + 1}/${script.lines.length} ${line.who}: ${line.say.slice(0, 50)}…`);
}
console.log("Done: ui/demo-call/");
