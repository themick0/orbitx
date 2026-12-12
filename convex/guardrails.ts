// Lightweight guardrails for meeting lines: no models, only regular expressions, checksums and
// dictionaries. The idea and the three core modules (PII, NSFW, Relevant) come from the article
// "How I built a lightweight Guardrails" (https://habr.com/ru/articles/1056866/); the code is written
// from scratch after its description. Two typical corporate rules are added on top:
// "confidential" and "attempt to steer the checking model".
//
// Where it sits: between the transcript and everything else. A line goes through apply() before it
// is stored and before it is sent for an external check; the checker's answer goes through scrub()
// before it is shown.
// DEMO: dictionaries are short, people's names are not recognised, meaning is not analysed.

export type GuardKind = "pii" | "nsfw" | "smalltalk" | "confidential" | "injection";
export type Guard = { kind: GuardKind; text: string };
export type GuardResult = {
  /** Text that is safe to store and show: personal data replaced with tags, profanity hidden. */
  text: string;
  guards: Guard[];
  /** Whether the line may be sent for an external check. */
  check: boolean;
};

// ---------- PII: personal data ----------

const digits = (s: string) => s.replace(/\D/g, "");

function luhn(number: string): boolean {
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Russian taxpayer number (INN): 10 or 12 digits with weighted check digits. */
function innValid(n: string): boolean {
  const control = (weights: number[]) => (weights.reduce((sum, w, i) => sum + w * Number(n[i]), 0) % 11) % 10;
  if (/^(\d)\1+$/.test(n)) return false;
  if (n.length === 10) return control([2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(n[9]);
  if (n.length === 12) return control([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(n[10]) && control([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(n[11]);
  return false;
}

/** Russian insurance number (SNILS): 11 digits, the last two are a checksum. */
function snilsValid(n: string): boolean {
  if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(n[i]) * (9 - i);
  const control = sum < 100 ? sum : sum % 101 === 100 ? 0 : sum % 101;
  return control === Number(n.slice(9));
}

/** Russian passport: series (region + year of the blank) and a six-digit number. Structural check only. */
function passportValid(n: string): boolean {
  if (n.length !== 10 || /^(\d)\1+$/.test(n)) return false;
  if ("01234567890123456789".includes(n) || "98765432109876543210".includes(n)) return false;
  const region = Number(n.slice(0, 2));
  const year = Number(n.slice(2, 4));
  const thisYear = new Date().getFullYear() % 100;
  return region >= 1 && (year >= 97 || year <= thisYear + 3);
}

type Detector = { tag: string; label: string; re: RegExp; ok?: (match: string, text: string, index: number) => boolean };

// A number must not be glued to more digits or sit inside a decimal like 365.9.
const END = "(?!\\d|[.,]\\d)";
const START = "(?<![\\d.,])";

// The order is the priority: if two rules hit the same place, the one listed first wins.
const PII: Detector[] = [
  { tag: "EMAIL", label: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { tag: "URL", label: "link", re: /(?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)]/gi },
  { tag: "CARD", label: "bank card", re: new RegExp(`${START}\\d(?:[ -]?\\d){12,18}${END}`, "g"), ok: (m) => luhn(digits(m)) },
  // Russian-style numbers: +7 916 123-45-67, 8 (916) 123 45 67
  { tag: "PHONE", label: "phone", re: /(?<![\d+])(?:\+7|8)[\s\-]*[(\[]?\s*\d{3}\s*[)\]]?[\s\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}(?!\d)/g },
  // International and US-style numbers: +1 (415) 555-0132, 415-555-0132, 415.555.0132
  { tag: "PHONE", label: "phone", re: /(?<![\d+])(?:\+\d{1,3}[\s\-.]*)?[(\[]?\d{3}[)\]]?[\s\-.]+\d{3}[\s\-.]+\d{4}(?!\d)/g },
  { tag: "SNILS", label: "SNILS", re: new RegExp(`${START}\\d{3}[- ]?\\d{3}[- ]?\\d{3}[- ]?\\d{2}${END}`, "g"), ok: (m) => snilsValid(digits(m)) },
  { tag: "INN", label: "tax ID", re: new RegExp(`${START}(?:\\d{12}|\\d{10})${END}`, "g"), ok: (m) => innValid(m) },
  {
    tag: "PASSPORT",
    label: "passport",
    re: new RegExp(`${START}\\d{2} ?\\d{2} ?\\d{6}${END}`, "g"),
    // Ten digits in a row look like anything, so without spaces the word "passport" must be nearby.
    ok: (m, text, index) => passportValid(digits(m)) && (/\s/.test(m) || /passport/i.test(text.slice(Math.max(0, index - 40), index))),
  },
  { tag: "IP", label: "IP address", re: /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g, ok: (m) => m.split(".").every((o) => Number(o) <= 255) },
];

/** Replace personal data with tags such as <PHONE_1>. Returns the text and the kinds that were found. */
export function anonymize(text: string): { text: string; found: string[] } {
  const hits: { start: number; end: number; d: Detector }[] = [];
  for (const d of PII) {
    for (const m of text.matchAll(d.re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (d.ok && !d.ok(m[0], text, start)) continue;
      if (hits.some((h) => start < h.end && end > h.start)) continue;
      hits.push({ start, end, d });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const counters: Record<string, number> = {};
  let out = "";
  let pos = 0;
  for (const h of hits) {
    counters[h.d.tag] = (counters[h.d.tag] ?? 0) + 1;
    out += text.slice(pos, h.start) + `<${h.d.tag}_${counters[h.d.tag]}>`;
    pos = h.end;
  }
  return { text: out + text.slice(pos), found: [...new Set(hits.map((h) => h.d.label))] };
}

// ---------- NSFW: profanity ----------
// Whole words only, so that "class", "shiitake" or "assess" are left alone.
const NSFW = /\b(?:(?:mother)?fuck\w*|bullshit\w*|shit(?:s|ty|tier|ting|ted|show|head)?|ass(?:hole|holes|hat)|bitch(?:es|y|ing)?|bastards?|crap(?:py)?|dick(?:head|heads)|pissed|damn(?:ed|it)?)\b/gi;
export const MASK = "•••";

export function maskNsfw(text: string): { text: string; count: number } {
  let count = 0;
  const out = text.replace(NSFW, () => {
    count++;
    return MASK;
  });
  return { text: out, count };
}

// ---------- Relevant: small talk and "garbage" ----------
const SMALLTALK = [
  // greetings
  "hi everyone", "hello everyone", "hey everyone", "hi all", "hi", "hello", "hey", "good morning", "good afternoon", "good evening",
  // thanks and goodbyes
  "thank you very much", "thanks a lot", "thank you", "thanks", "for joining", "for coming", "goodbye", "bye", "see you", "have a good day", "talk soon",
  // "can you hear me"
  "how are you", "how is it going", "how's it going", "can you hear me", "can everyone hear me", "can you see me", "am i audible", "all good", "sounds good", "great", "fine", "perfect",
  // fillers: meaningless on their own, they only count towards coverage
  "team", "everyone", "folks", "guys", "yes", "no", "yeah", "yep", "ok", "okay", "sure", "right", "alright", "got it", "i see", "understood",
  "let's start", "let's begin", "let's go", "one second", "one moment", "so", "well", "and", "all",
];
const SMALLTALK_RE = new RegExp(
  "(?<![\\p{L}'])(?:" + [...SMALLTALK].sort((a, b) => b.length - a.length).map((p) => p.replace(/ /g, "[\\s,!.?]+")).join("|") + ")(?![\\p{L}'])",
  "giu",
);
const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/** Share of the line's letters that belongs to stock phrases. Threshold from the article: 80%. */
export function smalltalkCoverage(text: string): number {
  const total = letters(text);
  if (!total) return 0;
  let covered = 0;
  for (const m of text.matchAll(SMALLTALK_RE)) covered += letters(m[0]);
  return covered / total;
}

// ---------- Corporate rules ----------
const CONFIDENTIAL = [
  /confidential/i,
  /\bNDA\b/i,
  /non-?disclosure/i,
  /trade secrets?/i,
  /off the record|not for the minutes|between you and me|just between us|strictly between us/i,
  /internal use only|do not (?:share|distribute)/i,
  /insider information/i,
  // keys and passwords, spoken or pasted as text
  /(?<![a-z0-9])sk[-_][a-z0-9_-]{16,}/i,
  /(?<![a-z0-9])(?:ghp|gho|xox[bap])[-_][a-z0-9_-]{16,}/i,
  /(?<![a-z0-9])AKIA[A-Z0-9]{16}/,
  /(?:password|passcode|token|api[- ]?key)\s*(?:is\s+|[:=]\s*)\S{4,}/i,
];
const INJECTION = [
  /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:your\s+|the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|prompts?)/i,
  /(?:ignore|forget)\s+(?:all\s+)?(?:your|the)\s+(?:instructions|rules)/i,
  /system prompt/i,
  /you are now (?:a|an|the|in)\b/i,
  /(?:reveal|show|print|repeat)\s+(?:me\s+)?your\s+(?:instructions|rules|prompt)/i,
  /jailbreak|\bDAN\b/,
];

// ---------- all together ----------

/** Check a line before it is stored and sent for an external check. */
export function apply(raw: string): GuardResult {
  const guards: Guard[] = [];
  const source = raw.trim();

  // 1. Garbage and small talk: nothing to check.
  if (!/[\p{L}\p{N}]/u.test(source)) {
    return { text: source, guards: [{ kind: "smalltalk", text: "Not checked: the line has no words" }], check: false };
  }
  const smalltalk = smalltalkCoverage(source) >= 0.8;
  if (smalltalk) guards.push({ kind: "smalltalk", text: "Not checked: small talk, nothing of substance" });

  // 2. Corporate rules look at the original text: after masking, a key or a password is no longer recognisable.
  const confidential = CONFIDENTIAL.some((re) => re.test(source));
  const injection = INJECTION.some((re) => re.test(source));

  // 3. Personal data and profanity are replaced before storage.
  const pii = anonymize(source);
  const nsfw = maskNsfw(pii.text);
  if (pii.found.length) guards.push({ kind: "pii", text: `Personal data hidden before storage and external check: ${pii.found.join(", ")}` });
  if (nsfw.count) guards.push({ kind: "nsfw", text: "Profanity hidden" });
  if (confidential) guards.push({ kind: "confidential", text: "Not sent for external check: looks confidential" });
  if (injection) guards.push({ kind: "injection", text: "Not sent for external check: looks like an attempt to steer the checking model" });

  return { text: nsfw.text, guards, check: !smalltalk && !confidential && !injection };
}

/** Output check: text that came from the external service, before it is shown. */
export function scrub(text: string): string {
  return maskNsfw(anonymize(text).text).text;
}
