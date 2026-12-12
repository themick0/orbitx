# OrbitX (Sverka)

A window that, during a meeting, shows who says what, checks the claims it hears against open sources and
suggests questions for the speaker. This is a **hackathon demo**, not a finished product.

## What really works

Open `ui/live.html` and press "Start demo call":

1. a line is played (the voice is synthesised by **ElevenLabs**);
2. the audio goes to **ElevenLabs Scribe** and comes back as text;
3. the text passes the **guardrails**: personal data is replaced with tags, profanity is hidden; small talk,
   confidential lines and attempts to steer the model are not sent outside;
4. the cleaned line is stored in **Convex**, and the window receives it through a subscription;
5. **Exa** finds the claim in the line, searches open sources and returns a verdict, an explanation,
   questions and links; a card appears under the line.

The same path works for the microphone and for a typed line.

| Technology | Where in the code | What it does |
| --- | --- | --- |
| Exa | `convex/check.ts` | `POST /answer` with an output schema: verdict, "what the sources say", questions, links |
| ElevenLabs | `convex/http.ts`, `scripts/make-demo-call.ts` | Scribe transcribes speech; Text to Speech voiced the demo call |
| Convex | `convex/` | stores the meeting, pushes changes to the window, holds the keys, calls Exa and ElevenLabs |
| Guardrails | `convex/guardrails.ts` | regular expressions, checksums and dictionaries, no models |

## v2 interface

The second interface follows the pitch deck: dark OrbitX look, the call on the left and fact-check cards on the right.

- `ui/v2.html`: scripted call, no network (`ui/v2/mock.js`): a $120k contract and three reasons to sign it.
- `ui/v2-live.html`: the same interface on the live chain (shares `ui/live.js` with v1).

What a card shows:

- The number first, as `said → found` (for example `1% → 4%`), then the verdict, then `topic · source`.
- Verdicts: Matches, Contradicted (web), Conflicts (company data, scripted demo only), Unverifiable.
- Unverifiable is neutral: grey card, no question.
- The header sums it up: "3 checked · 2 wrong."

For the headline the check returns three optional short fields (`said`, `found`, `topic`); cards without them fall back to the claim text. The v1 pages keep working on the same deployment.

## Guardrails

Based on the article ["How I built a lightweight Guardrails"](https://habr.com/ru/articles/1056866/):
the same three modules, with the code written from scratch after its description, plus two corporate rules.

| Rule | What it catches | What happens |
| --- | --- | --- |
| PII | phone, email, link, bank card (Luhn check), tax ID and SNILS (checksums), passport, IP address | replaced with a tag such as `<PHONE_1>` before storage and before Exa |
| NSFW | profanity from a dictionary | the word is hidden |
| Relevant | small talk (stock phrases cover 80% of the letters or more), lines without words | not checked |
| Confidential | "NDA", "trade secret", "off the record", keys and passwords | not sent for the external check |
| Model steering | "ignore previous instructions" and the like | not sent for the external check |

Tests: `bun test scripts/`.

## Running it

```bash
bun install
cp .env.example .env.local        # fill in the keys
bunx convex env set EXA_API_KEY "<Exa key>"
bunx convex env set ELEVENLABS_API_KEY "<ElevenLabs key>"
bunx convex dev --once            # deploy the functions
bun run ui                        # http://localhost:4317/live.html
```

The Convex deployment addresses used by the page are in `ui/config.js`.
To voice the demo call again, delete `ui/demo-call/*.mp3` and run `bun run demo:audio`.

## Folders

- `ui/live.html`, `ui/live.js`: live mode (v1 window).
- `ui/v2.html`, `ui/v2-live.html`, `ui/v2/`: the v2 interface.
- `ui/index.html`, `ui/desktop.html`: the same interface on a recorded scenario, no network (`ui/mock.js`).
- `ui/app.js`, `ui/styles.css`: the window itself; it receives events and does not know where they come from.
- `convex/`: the backend. `scripts/`: demo call voicing and guardrails tests.
- `mac/`: a real floating window for macOS (shows the recorded scenario for now). `artifact/`: a demo page to share by link.

## Demo limitations

- Claims are checked against open sources only. Checking against a company's internal data is shown in the recorded scenario (`ui/index.html`), not live.
- Demo call participants come from the script; a line from the microphone is labelled "You", speakers are not told apart.
- A line appears as a whole after a pause, not word by word.
- The Convex addresses are open: anyone who knows them can spend requests. Replace the keys before a public showing.
- Guardrails do not understand meaning and do not recognise people's names; the dictionaries are short.
- Check results are cached by line text, so a repeated run of the demo call answers instantly ("cached").
