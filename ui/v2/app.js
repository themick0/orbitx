// OrbitX v2 UI. Same event contract as v1 (ui/app.js): events come from the mock (v2/mock.js)
// or from live mode (ui/live.js), and all screen state is built in handle().
// Layout: the call on the left (who is speaking, live caption), fact-check cards on the right.
// A card leads with the number: "said → found", then the verdict word, then "topic · source".

(() => {
  const root = document.getElementById("app");

  const LOGO =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 9.2A9 9 0 1 1 14.8 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>';
  const SHIELD =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" d="M8 1.6l4.9 1.8v4c0 3-1.9 5.5-4.9 6.8-3-1.300-4.900-3.800-4.900-6.800v-4L8 1.600z"/><path d="M5.800 8.100l1.600 1.600 2.900-3.300" stroke="currentColor" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  root.classList.add("ox");
  root.innerHTML = `
    <section class="ox-stage" aria-label="Call">
      <header class="ox-top">
        <span class="ox-brand">${LOGO}<b>OrbitX</b></span>
        <span class="ox-meeting" data-id="title"></span>
        <span class="ox-live" data-id="live"><i></i><time data-id="clock">00:00</time></span>
      </header>
      <div class="ox-grid" data-id="grid"></div>
      <div class="ox-caption" data-id="caption" aria-live="polite"></div>
    </section>
    <aside class="ox-panel" data-tab="checks" aria-label="Fact check">
      <div class="ox-summary">
        <div class="ox-eyebrow">Fact-check results</div>
        <div class="ox-headline" data-id="headline"></div>
        <div class="ox-stats" data-id="stats"></div>
      </div>
      <div class="ox-tabs" role="tablist">
        <button role="tab" data-tab="checks" aria-selected="true">Checks</button>
        <button role="tab" data-tab="transcript" aria-selected="false">Transcript</button>
      </div>
      <div class="ox-list ox-checks" data-id="checks"></div>
      <div class="ox-list ox-transcript" data-id="transcript"></div>
    </aside>`;

  const $ = (id) => root.querySelector(`[data-id="${id}"]`);
  const panel = root.querySelector(".ox-panel");

  /** Build an element. Text is always inserted as text. */
  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    node.append(...kids.flat().filter((k) => k != null && k !== false));
    return node;
  }
  const svg = (markup, cls) => {
    const span = el("span", { class: cls, "aria-hidden": "true" });
    span.innerHTML = markup;
    return span;
  };

  // Muted tile colors, as on a call grid.
  const COLORS = ["#5d6b8c", "#7b5c93", "#4f7d86", "#8a7350", "#8a5a66", "#5f8468"];

  const state = {
    people: new Map(), // id -> { id, name, role, color }
    utterances: new Map(), // id -> { id, speaker, text, at, final, guards }
    cards: new Map(), // id -> card
    asked: new Set(), // "cardId:question index"
    last: null, // id of the latest utterance, shown as the caption
  };

  // ---------- verdicts ----------
  // tone: ok (green) · warn (amber, contradicted by the web) · bad (coral, conflicts with company data) · none (grey)
  function tone(card) {
    if (card.status !== "done") return "none";
    if (card.verdict === "confirmed") return "ok";
    if (card.verdict === "unverifiable") return "none";
    return card.basis === "internal" && card.verdict === "contradicted" ? "bad" : "warn";
  }
  function label(card) {
    if (card.status === "failed") return "Check failed";
    if (card.status !== "done") return "Checking";
    if (card.verdict === "confirmed") return "Matches";
    if (card.verdict === "unverifiable") return "Unverifiable";
    if (card.verdict === "imprecise") return "Imprecise";
    return card.basis === "internal" ? "Conflicts" : "Contradicted";
  }
  const isWrong = (card) => card.status === "done" && (card.verdict === "contradicted" || card.verdict === "imprecise");
  const isChecked = (card) => card.status === "done" && card.verdict !== "unverifiable";
  const sourceName = (card) => card.sourceLabel ?? (card.basis === "internal" ? "company data" : "web");

  // ---------- helpers ----------
  const clockText = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  const first = (name) => name.split(/\s+/)[0];
  function person(id) {
    if (!state.people.has(id)) state.people.set(id, { id, name: id, role: "", color: COLORS[state.people.size % COLORS.length] });
    return state.people.get(id);
  }
  const avatar = (who, cls = "") => el("span", { class: `ox-avatar ${cls}`, style: `--c:${who.color}` }, (who.name[0] ?? "?").toUpperCase());
  const cardsOf = (utteranceId) => [...state.cards.values()].filter((c) => c.utteranceId === utteranceId);

  // Guardrails replace personal data with tags like <PHONE_1> and profanity with dots. Here they become chips.
  const TAGS = { PHONE: "phone", EMAIL: "email", URL: "link", INN: "tax ID", PASSPORT: "passport", SNILS: "SNILS", CARD: "card", IP: "IP address" };
  function masked(text) {
    return text.split(/(<[A-Z]+_\d+>|•••)/).map((part) => {
      const tag = /^<([A-Z]+)_\d+>$/.exec(part);
      if (tag) return el("span", { class: "ox-tag", title: "Hidden: personal data" }, TAGS[tag[1]] ?? "hidden");
      if (part === "•••") return el("span", { class: "ox-tag", title: "Hidden: profanity" }, "•••");
      return part;
    });
  }
  /** Line text with the checked quotes underlined in the verdict color. */
  function highlighted(text, cards) {
    const lower = text.toLowerCase();
    const ranges = [];
    for (const card of cards) {
      if (!card.quote) continue;
      const start = lower.indexOf(card.quote.toLowerCase());
      if (start >= 0) ranges.push({ start, end: start + card.quote.length, card });
    }
    ranges.sort((a, b) => a.start - b.start);
    const out = [];
    let pos = 0;
    for (const r of ranges) {
      if (r.start < pos) continue;
      out.push(...masked(text.slice(pos, r.start)));
      out.push(el("mark", { class: `ox-hl t-${tone(r.card)}${r.card.status === "checking" ? " checking" : ""}`, title: label(r.card), onclick: () => showCard(r.card.id) }, masked(text.slice(r.start, r.end))));
      pos = r.end;
    }
    out.push(...masked(text.slice(pos)));
    return out;
  }

  // ---------- call grid ----------
  function renderGrid() {
    const speaking = new Set([...state.utterances.values()].filter((u) => !u.final).map((u) => u.speaker));
    const people = [...state.people.values()];
    const grid = $("grid");
    grid.dataset.count = String(people.length);
    grid.replaceChildren(
      ...people.map((p) => {
        const mine = [...state.cards.values()].filter((c) => c.speaker === p.id && c.status === "done");
        return el(
          "div",
          { class: `ox-tile${speaking.has(p.id) ? " speaking" : ""}` },
          avatar(p),
          el("span", { class: "ox-name" }, first(p.name), p.role ? el("small", {}, p.role) : null),
          mine.length ? el("span", { class: "ox-tile-dots", title: `${mine.length} checked` }, mine.map((c) => el("i", { class: `t-${tone(c)}` }))) : null,
        );
      }),
    );
    if (!people.length) grid.append(el("p", { class: "ox-empty" }, "Nobody on the call yet."));
  }

  function renderCaption() {
    const u = state.last && state.utterances.get(state.last);
    const box = $("caption");
    if (!u) return box.replaceChildren(el("span", { class: "ox-caption-idle" }, "Captions appear here when someone speaks."));
    const who = person(u.speaker);
    box.replaceChildren(
      el("b", {}, first(who.name)),
      u.text ? el("span", {}, highlighted(u.text, cardsOf(u.id))) : el("span", { class: "ox-wave", "aria-label": "speaking" }, el("i"), el("i"), el("i")),
    );
  }

  // ---------- summary ----------
  function renderSummary() {
    const cards = [...state.cards.values()];
    const checked = cards.filter(isChecked).length;
    const wrong = cards.filter(isWrong).length;
    const pending = cards.filter((c) => c.status === "checking").length;
    const head = $("headline");
    if (!checked) head.replaceChildren(el("span", { class: "dim" }, pending ? "Checking…" : "Listening."));
    else head.replaceChildren(`${checked} checked`, el("span", { class: "dim" }, " · "), el("span", { class: wrong ? "" : "dim" }, `${wrong} wrong.`));
    const n = (t) => cards.filter((c) => c.status === "done" && tone(c) === t && c.verdict !== "unverifiable").length;
    const neutral = cards.filter((c) => c.status === "done" && c.verdict === "unverifiable").length;
    const stat = (t, count, text) => el("span", { class: `ox-stat t-${t}${count ? "" : " zero"}` }, el("i"), el("b", {}, String(count)), text);
    $("stats").replaceChildren(stat("ok", n("ok"), "match"), stat("warn", n("warn"), "contradicted"), stat("bad", n("bad"), "conflict"), stat("none", neutral, "unverifiable"));
  }

  // ---------- cards ----------
  const shown = new Set();

  function hero(card) {
    if (card.status !== "done") return el("div", { class: "ox-hero small" }, card.claim || card.quote || masked(state.utterances.get(card.utteranceId)?.text ?? ""));
    if (card.verdict === "unverifiable") return el("div", { class: "ox-hero dim" }, "Unverifiable");
    const said = (card.said ?? "").trim();
    const found = (card.found ?? "").trim();
    if (card.verdict === "confirmed" && (found || said)) return el("div", { class: "ox-hero" }, found || said);
    if (said && found && said !== found) return el("div", { class: "ox-hero" }, el("span", { class: "was" }, said), el("span", { class: "arrow" }, "→"), found);
    if (found) return el("div", { class: "ox-hero" }, found);
    return el("div", { class: "ox-hero small" }, card.claim || card.quote); // older checks carry no short values
  }

  function askButton(card, i) {
    const key = `${card.id}:${i}`;
    const asked = state.asked.has(key);
    return el(
      "button",
      { class: `ox-ask${asked ? " asked" : ""}`, role: "checkbox", "aria-checked": String(asked), title: asked ? "Asked" : "Mark as asked", onclick: () => toggleAsked(key) },
      el("span", { class: "ox-ask-mark" }),
      el("span", {}, card.questions[i]),
    );
  }

  function evidence(card) {
    const ev = card.evidence;
    if (!ev) return null;
    const host = (url) => new URL(url).hostname.replace(/^www\./, "");
    const body = ev.links
      ? el("ul", { class: "ox-links" }, ev.links.map((l) => el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.title), el("span", {}, host(l.url)))))
      : el("table", {}, el("tr", {}, ev.columns.map((c) => el("th", {}, c))), ev.rows.map((row) => el("tr", {}, row.map((cell) => el("td", {}, cell)))));
    return el("details", { class: "ox-evidence" }, el("summary", {}, ev.links ? `${ev.links.length} ${ev.links.length === 1 ? "source" : "sources"}` : `Evidence: ${ev.source}`), body);
  }

  function cardNode(card) {
    const who = person(card.speaker);
    const u = state.utterances.get(card.utteranceId);
    const t = tone(card);
    const done = card.status === "done";
    const neutral = done && card.verdict === "unverifiable";
    // No evidence, no red card: an unverifiable claim stays neutral and carries no question.
    const questions = done && !neutral && card.verdict !== "confirmed" ? card.questions ?? [] : [];
    const time = card.cached ? "cached" : card.checkSeconds ? `${card.checkSeconds}s` : null;
    // Animate a card only when it first appears and when its verdict lands, not on every re-render.
    const stage = `${card.id}:${card.status}`;
    const enter = !shown.has(stage);
    shown.add(stage);
    return el(
      "article",
      { class: `ox-card t-${t}${done ? "" : " pending"}${enter ? " enter" : ""}`, id: `card-${card.id}` },
      el(
        "div",
        { class: "ox-card-head" },
        done || card.status === "failed" ? el("i", { class: "ox-dot" }) : svg(LOGO, "ox-spin"),
        el("span", { class: "ox-verdict" }, label(card)),
        el("span", { class: "ox-by" }, first(who.name), u ? ` · ${clockText(u.at)}` : "", time ? ` · ${time}` : ""),
      ),
      hero(card),
      done
        ? el("div", { class: "ox-topic" }, neutral ? "Neutral verdict, no question" : [card.topic, sourceName(card)].filter(Boolean).join(" · "))
        : el("div", { class: "ox-topic" }, card.status === "failed" ? "The checking service did not respond" : `Checking ${sourceName(card)}…`),
      done && (neutral ? card.claim : card.actual) ? el("p", { class: "ox-actual" }, neutral ? card.claim : card.actual) : null,
      questions.length ? el("div", { class: "ox-asks" }, el("span", { class: "ox-asks-title" }, "Ask"), questions.map((_, i) => askButton(card, i))) : null,
      done && !neutral ? evidence(card) : null,
    );
  }

  /** Guardrail events are part of the stream: what was hidden or kept away from the external check. */
  const guardNode = (u, g) => el("div", { class: "ox-guard", id: `guard-${u.id}-${g.kind}` }, svg(SHIELD, "ox-shield"), el("span", {}, el("b", {}, "Guardrail"), ` · ${first(person(u.speaker).name)} · ${g.text}`));

  function renderChecks() {
    const box = $("checks");
    const open = new Set([...box.querySelectorAll("details[open]")].map((d) => d.closest(".ox-card").id));
    const items = [];
    for (const u of state.utterances.values()) {
      for (const g of u.guards ?? []) items.push({ at: u.at, node: guardNode(u, g) });
      for (const c of cardsOf(u.id)) items.push({ at: u.at + 0.01, node: cardNode(c) });
    }
    items.sort((a, b) => b.at - a.at); // newest first
    box.replaceChildren(...items.map((i) => i.node));
    if (!items.length) box.append(el("p", { class: "ox-empty" }, "Checks appear here when someone states a number, a date or a fact."));
    for (const id of open) box.querySelector(`#${CSS.escape(id)} details`)?.setAttribute("open", "");
  }

  function renderTranscript() {
    const box = $("transcript");
    const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const lines = [...state.utterances.values()].filter((u) => u.text).sort((a, b) => a.at - b.at);
    box.replaceChildren(
      ...lines.map((u) => {
        const who = person(u.speaker);
        return el(
          "div",
          { class: `ox-line${u.final ? "" : " speaking"}`, id: `line-${u.id}` },
          avatar(who, "small"),
          el(
            "div",
            {},
            el("div", { class: "ox-line-who" }, el("b", {}, who.name), who.role ? el("span", {}, who.role) : null, el("time", {}, clockText(u.at))),
            el("p", {}, highlighted(u.text, cardsOf(u.id))),
            (u.guards ?? []).map((g) => el("div", { class: "ox-line-guard" }, svg(SHIELD, "ox-shield"), g.text)),
          ),
        );
      }),
    );
    if (!lines.length) box.append(el("p", { class: "ox-empty" }, "The transcript is empty."));
    if (stick) box.scrollTop = box.scrollHeight;
  }

  function renderAll() {
    renderGrid();
    renderCaption();
    renderSummary();
    renderChecks();
    renderTranscript();
  }

  function toggleAsked(key) {
    if (state.asked.has(key)) state.asked.delete(key);
    else state.asked.add(key);
    renderChecks();
  }
  function setTab(tab) {
    panel.dataset.tab = tab;
    for (const b of root.querySelectorAll(".ox-tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  }
  function showCard(cardId) {
    setTab("checks");
    const node = root.querySelector(`#card-${CSS.escape(cardId)}`);
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    node.classList.remove("flash");
    void node.offsetWidth;
    node.classList.add("flash");
  }
  for (const b of root.querySelectorAll(".ox-tabs button")) b.addEventListener("click", () => setTab(b.dataset.tab));

  // ---------- events ----------
  function handle(ev) {
    switch (ev.type) {
      case "reset":
        state.people.clear();
        state.utterances.clear();
        state.cards.clear();
        state.asked.clear();
        state.last = null;
        shown.clear();
        renderAll();
        break;
      case "meeting":
        $("title").textContent = ev.meeting.title;
        ev.meeting.participants.forEach((p, i) => state.people.set(p.id, { ...p, color: COLORS[i % COLORS.length] }));
        renderGrid();
        break;
      case "partial":
      case "utterance":
        state.utterances.set(ev.utterance.id, { ...ev.utterance, final: ev.type === "utterance" });
        state.last = ev.utterance.id;
        // Words arrive several times a second: the cards are rebuilt only when a line is final,
        // so a click on a question or a source is not lost mid-sentence.
        if (ev.type === "utterance") renderAll();
        else {
          renderGrid();
          renderCaption();
          renderTranscript();
        }
        break;
      case "card":
        state.cards.set(ev.card.id, ev.card);
        renderAll();
        break;
      case "remove": // a "speaking…" placeholder replaced by the transcript
        state.utterances.delete(ev.utteranceId);
        if (state.last === ev.utteranceId) state.last = [...state.utterances.values()].sort((a, b) => b.at - a.at)[0]?.id ?? null;
        renderAll();
        break;
      case "card-remove":
        state.cards.delete(ev.cardId);
        renderAll();
        break;
      case "clock":
        $("clock").textContent = clockText(ev.seconds);
        break;
      case "status":
        $("live").classList.toggle("off", ev.state !== "live");
        $("live").title = ev.state === "live" ? "Listening" : ev.state === "ended" ? "Meeting ended" : "Paused";
        break;
    }
  }

  renderAll();
  window.Callcheck = { handle }; // live mode (ui/live.js) feeds events in here

  // ---------- demo controls (mock page only) ----------
  if (!window.CallcheckMock) return;
  const player = window.CallcheckMock.createPlayer((ev) => {
    handle(ev);
    const toggle = document.getElementById("demo-toggle");
    if (ev.type !== "status" || !toggle) return;
    toggle.textContent = ev.state === "live" ? "Pause" : "Resume";
    toggle.disabled = ev.state === "ended";
  });
  const demo = (id) => document.getElementById(id);
  demo("demo-toggle")?.addEventListener("click", player.toggle);
  demo("demo-restart")?.addEventListener("click", player.restart);
  demo("demo-all")?.addEventListener("click", player.showAll);
  demo("demo-speed")?.addEventListener("change", (e) => player.setSpeed(Number(e.target.value)));
  const params = new URLSearchParams(location.search); // ?all shows the whole meeting at once, ?speed=4 speeds it up
  if (params.has("speed")) player.setSpeed(Number(params.get("speed")) || 1);
  player.start();
  if (params.has("all")) player.showAll();
})();
