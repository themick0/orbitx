// The UI. It knows nothing about where events come from: they are fed either by the mock (mock.js)
// or by live mode (live.js: Convex + ElevenLabs + Exa). All screen state is built from events in handle().
// The window markup is built inside the #app element, so the same window is shown
// both as a standalone page (index.html) and on the desktop mockup (desktop.html).

(() => {
  const root = document.getElementById("app");

  // Icons in the spirit of SF Symbols (simplified). Static markup, no user data in it.
  const ICONS = {
    contradicted:
      '<svg viewBox="0 0 16 16"><path fill="currentColor" d="M8 1.5c.52 0 1 .28 1.26.74l5.5 9.76c.53.94-.15 2.1-1.26 2.1h-11c-1.1 0-1.79-1.16-1.26-2.1l5.5-9.76C7 1.78 7.48 1.5 8 1.5z"/><path d="M8 5.6v3.6" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.5" r=".9" fill="#fff"/></svg>',
    imprecise:
      '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M8 4.3v4.2" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.2" r=".9" fill="#fff"/></svg>',
    unverifiable:
      '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M6.1 6.4a1.9 1.9 0 1 1 2.8 1.67c-.6.33-.9.72-.9 1.33" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round"/><circle cx="8" cy="11.6" r=".85" fill="#fff"/></svg>',
    confirmed:
      '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.9 8.3l2.1 2.1 4.1-4.6" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    filter: '<svg viewBox="0 0 16 16"><path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    down: '<svg viewBox="0 0 16 16"><path d="M8 3v9.5M4 8.8l4 4 4-4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shield: '<svg viewBox="0 0 16 16"><path fill="currentColor" d="M8 1.3l5.2 1.9v4.3c0 3.2-2.1 5.9-5.2 7.2-3.1-1.3-5.2-4-5.2-7.2V3.2L8 1.3z"/><path d="M5.6 8.1l1.7 1.7 3.2-3.6" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevron: '<svg viewBox="0 0 16 16"><path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  root.classList.add("cc");
  root.innerHTML = `
    <div class="cc-window" data-tab="feed">
      <header class="cc-toolbar">
        <div class="cc-titlebar">
          <div class="cc-lights" aria-hidden="true"><i></i><i></i><i></i></div>
          <div class="cc-title"><strong>Sverka</strong><span data-id="title"></span></div>
          <span class="cc-live" data-id="live" title="Transcribing"><i></i><time data-id="clock">00:00</time></span>
        </div>
        <div class="cc-people-row">
          <div class="cc-people" data-id="people" aria-label="Participants"></div>
          <button class="cc-icon-btn" data-id="only-problems" aria-pressed="false" title="Show only lines with problems" aria-label="Problems only">${ICONS.filter}</button>
        </div>
        <div class="cc-seg" role="tablist" aria-label="Section">
          <button role="tab" data-tab="feed" aria-selected="true">Feed</button>
          <button role="tab" data-tab="questions" aria-selected="false">Questions<span class="cc-seg-badge" data-id="tab-q-count" hidden></span></button>
        </div>
        <div class="cc-counts" data-id="counts"></div>
      </header>
      <div class="cc-body">
        <section class="cc-feed-wrap" aria-label="Meeting feed">
          <div class="cc-feed" data-id="feed"></div>
          <button class="cc-latest" data-id="to-latest" hidden>${ICONS.down}<span>Jump to latest</span></button>
        </section>
        <aside class="cc-inspector" aria-label="Questions for speakers">
          <h2>Questions for speakers</h2>
          <p class="cc-empty" data-id="q-empty">Questions will appear when someone makes a claim that contradicts the data or can't be verified.</p>
          <ol data-id="q-list"></ol>
        </aside>
      </div>
    </div>`;

  const $ = (id) => root.querySelector(`[data-id="${id}"]`);
  const win = root.querySelector(".cc-window");
  const feed = $("feed");
  const toLatest = $("to-latest");

  /** Build an element: el("p", { class: "x" }, "text", otherElement). Text is always inserted as text. */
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
  function icon(name) {
    const span = el("span", { class: "cc-icon", "aria-hidden": "true" });
    span.innerHTML = ICONS[name];
    return span;
  }

  const VERDICTS = {
    contradicted: { label: "Contradicts the data", problem: true },
    imprecise: { label: "Imprecise", problem: true },
    unverifiable: { label: "Can't verify", problem: true },
    confirmed: { label: "Confirmed", problem: false },
  };
  // Monogram colors, as in Contacts: a pair for the gradient.
  const WHO_COLORS = [
    ["#5ac8fa", "#007aff"],
    ["#ffb340", "#ff6b00"],
    ["#63e6be", "#0ca678"],
    ["#da8fff", "#8944ab"],
    ["#ff8fa3", "#d6336c"],
    ["#a9e34b", "#5c940d"],
  ];

  const state = {
    people: new Map(), // id -> { id, name, role, colors }
    utterances: new Map(), // id -> { id, speaker, text, at, final }
    cards: new Map(), // id -> card
    asked: new Set(), // "cardId:question index"
  };

  // ---------- helpers ----------
  const clockText = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const verdictClass = (card) => `v-${card.status === "done" ? card.verdict : card.status === "failed" ? "unverifiable" : "checking"}`;
  const verdictLabel = (card) => (card.basis === "public" && card.verdict === "contradicted" ? "Contradicts sources" : VERDICTS[card.verdict].label);
  const isProblem = (card) => card.status === "done" && VERDICTS[card.verdict]?.problem;
  const cardsOf = (utteranceId) => [...state.cards.values()].filter((c) => c.utteranceId === utteranceId);
  function person(id) {
    if (!state.people.has(id)) state.people.set(id, { id, name: id, role: "", colors: WHO_COLORS[state.people.size % WHO_COLORS.length] });
    return state.people.get(id);
  }
  const avatar = (who) => el("span", { class: "cc-avatar", style: `--a:${who.colors[0]};--b:${who.colors[1]}` }, initials(who.name));
  const plural = (n, one, many) => (n === 1 ? one : many);

  // ---------- utterance ----------
  /** Utterance text with claim quotes wrapped in highlights. */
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
      out.push(
        el("mark", { class: `cc-hl ${verdictClass(r.card)}`, title: r.card.status === "done" ? verdictLabel(r.card) : "Checking", onclick: () => flash(`note-${r.card.id}`) }, masked(text.slice(r.start, r.end))),
      );
      pos = r.end;
    }
    out.push(...masked(text.slice(pos)));
    return out;
  }

  // Guardrails replace personal data with tags like <PHONE_1> and profanity with dots. Here they become chips.
  const TAGS = { PHONE: "phone", EMAIL: "email", URL: "link", INN: "tax ID", PASSPORT: "passport", SNILS: "SNILS", CARD: "card", IP: "IP address" };
  function masked(text) {
    return text.split(/(<[A-Z]+_\d+>|•••)/).map((part) => {
      const tag = /^<([A-Z]+)_\d+>$/.exec(part);
      if (tag) return el("span", { class: "cc-tag", title: "Hidden: personal data" }, TAGS[tag[1]] ?? "hidden");
      if (part === "•••") return el("span", { class: "cc-tag", title: "Hidden: profanity" }, "•••");
      return part;
    });
  }

  /** A question with an "asked" check circle, as in Reminders. */
  function questionButton(card, i) {
    const key = `${card.id}:${i}`;
    const asked = state.asked.has(key);
    return el(
      "button",
      { class: `cc-q${asked ? " asked" : ""}`, role: "checkbox", "aria-checked": String(asked), title: asked ? "Question asked" : "Mark question as asked", onclick: () => toggleAsked(key) },
      el("span", { class: "cc-q-mark" }),
      el("span", { class: "cc-q-text" }, card.questions[i]),
    );
  }

  function evidenceBlock(ev) {
    if (!ev) return null;
    const host = (url) => new URL(url).hostname.replace(/^www\./, "");
    // Either a table from the internal database or links to open sources.
    const body = ev.links
      ? el("ul", { class: "cc-links" }, ev.links.map((l) => el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.title), el("span", {}, host(l.url)))))
      : el("table", {}, el("tr", {}, ev.columns.map((c) => el("th", {}, c))), ev.rows.map((row) => el("tr", {}, row.map((cell) => el("td", {}, cell)))));
    return el("details", { class: "cc-src" }, el("summary", {}, `Source: ${ev.source}`), body);
  }

  /** Note under an utterance: what was checked and what the data showed. */
  function note(card) {
    const cls = `cc-note ${verdictClass(card)}`;
    const id = `note-${card.id}`;
    const open = card.basis === "public"; // checked against open sources, not the company database
    if (card.status === "failed") return el("div", { class: `${cls} slim`, id }, icon("unverifiable"), el("span", {}, "Check failed: the service did not respond"));
    if (card.status !== "done") return el("div", { class: `${cls} slim`, id }, el("span", { class: "cc-spinner" }), el("span", {}, open ? "Checking open sources…" : "Checking against data…"));
    const v = VERDICTS[card.verdict];
    const time = card.cached ? "cached" : card.checkSeconds ? `${card.checkSeconds} s` : null;
    const head = el("div", { class: "cc-note-head" }, icon(card.verdict), el("span", { class: "cc-note-label" }, verdictLabel(card)), time && v.problem ? el("span", { class: "cc-note-time" }, time) : null);
    if (!v.problem) return el("div", { class: `${cls} slim`, id }, head, el("span", { class: "cc-note-plain" }, card.actual), evidenceBlock(card.evidence));
    return el(
      "div",
      { class: cls, id },
      head,
      el("p", { class: "cc-actual" }, card.actual),
      card.explanation ? el("p", { class: "cc-why" }, card.explanation) : null,
      card.questions.length ? el("div", { class: "cc-ask-title" }, "Ask") : null,
      card.questions.length ? el("ul", { class: "cc-ask" }, card.questions.map((_, i) => el("li", {}, questionButton(card, i)))) : null,
      evidenceBlock(card.evidence),
    );
  }

  function renderUtterance(id) {
    const u = state.utterances.get(id);
    if (!u) return;
    const who = person(u.speaker);
    const cards = cardsOf(id);
    const old = root.querySelector(`#utt-${CSS.escape(id)}`);
    // Keep expanded Source blocks open on re-render.
    const open = new Set([...(old?.querySelectorAll("details[open]") ?? [])].map((d) => d.parentElement.id));
    const node = el(
      "article",
      { class: `cc-utt${u.final ? "" : " speaking"}${cards.some(isProblem) ? " has-problem" : ""}`, id: `utt-${id}` },
      avatar(who),
      el(
        "div",
        { class: "cc-utt-body" },
        el("div", { class: "cc-who" }, el("b", {}, who.name), el("span", {}, who.role), el("time", {}, clockText(u.at))),
        el("p", { class: "cc-text" }, highlighted(u.text, cards)),
        (u.guards ?? []).map((g) => el("div", { class: `cc-guard g-${g.kind}` }, icon("shield"), el("span", {}, g.text))),
        cards.map(note),
      ),
    );
    for (const noteId of open) node.querySelector(`#${CSS.escape(noteId)} details`)?.setAttribute("open", "");
    if (old) old.replaceWith(node);
    else feed.append(node);
  }

  // ---------- header ----------
  function renderPeople() {
    const speaking = new Set([...state.utterances.values()].filter((u) => !u.final).map((u) => u.speaker));
    $("people").replaceChildren(
      ...[...state.people.values()].map((p) =>
        el(
          "span",
          { class: `cc-person${speaking.has(p.id) ? " speaking" : ""}`, title: `${p.name}, ${p.role}` },
          avatar(p),
          el("span", { class: "cc-person-name" }, `${p.name.split(" ")[0]} · ${p.role}`),
          el("span", { class: "cc-wave", "aria-label": "speaking" }, el("i"), el("i"), el("i")),
        ),
      ),
    );
  }

  function openQuestions() {
    const list = [];
    for (const card of state.cards.values()) if (isProblem(card)) card.questions.forEach((_, i) => list.push({ card, i, key: `${card.id}:${i}` }));
    return list;
  }

  function renderCounts() {
    const done = [...state.cards.values()].filter((c) => c.status === "done");
    const n = (...verdicts) => done.filter((c) => verdicts.includes(c.verdict)).length;
    const left = openQuestions().filter((q) => !state.asked.has(q.key)).length;
    const item = (verdict, count, text) => el("span", { class: `cc-count v-${verdict}${count ? "" : " zero"}` }, icon(verdict), `${count} ${text}`);
    const problems = n("contradicted", "imprecise");
    $("counts").replaceChildren(
      item("contradicted", problems, plural(problems, "discrepancy", "discrepancies")),
      item("unverifiable", n("unverifiable"), "no data"),
      item("confirmed", n("confirmed"), "confirmed"),
    );
    const badge = $("tab-q-count");
    badge.textContent = left ? String(left) : "";
    badge.hidden = !left;
  }

  // ---------- questions panel ----------
  function renderQuestions() {
    const items = openQuestions().reverse(); // newest first
    $("q-empty").hidden = items.length > 0;
    $("q-list").replaceChildren(
      ...items.map(({ card, i }) => {
        const who = person(card.speaker);
        return el(
          "li",
          { class: verdictClass(card) },
          questionButton(card, i),
          el("button", { class: "cc-q-from", title: "Show in feed", onclick: () => jumpTo(card.utteranceId) }, icon(card.verdict), el("span", {}, `${who.name}, ${who.role}`), icon("chevron")),
        );
      }),
    );
  }

  function toggleAsked(key) {
    if (state.asked.has(key)) state.asked.delete(key);
    else state.asked.add(key);
    renderUtterance(state.cards.get(key.split(":")[0]).utteranceId);
    renderQuestions();
    renderCounts();
  }

  // ---------- scrolling ----------
  const nearBottom = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  function keepAtBottom(change) {
    const stick = nearBottom();
    change();
    if (stick) feed.scrollTo({ top: feed.scrollHeight, behavior: "instant" });
    toLatest.hidden = nearBottom();
  }
  function flash(id) {
    const node = root.querySelector(`#${CSS.escape(id)}`);
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    const target = node.closest(".cc-utt") ?? node;
    target.classList.remove("flash");
    void target.offsetWidth;
    target.classList.add("flash");
  }
  function setTab(tab) {
    win.dataset.tab = tab;
    for (const b of root.querySelectorAll(".cc-seg button")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  }
  function setOnlyProblems(on) {
    win.classList.toggle("only-problems", on);
    $("only-problems").setAttribute("aria-pressed", String(on));
  }
  function jumpTo(utteranceId) {
    setTab("feed");
    setOnlyProblems(false);
    flash(`utt-${utteranceId}`);
  }
  feed.addEventListener("scroll", () => (toLatest.hidden = nearBottom()));
  toLatest.addEventListener("click", () => feed.scrollTo({ top: feed.scrollHeight, behavior: "smooth" }));
  for (const b of root.querySelectorAll(".cc-seg button")) b.addEventListener("click", () => setTab(b.dataset.tab));
  $("only-problems").addEventListener("click", () => setOnlyProblems(!win.classList.contains("only-problems")));

  // ---------- events ----------
  function handle(ev) {
    switch (ev.type) {
      case "reset":
        state.people.clear();
        state.utterances.clear();
        state.cards.clear();
        state.asked.clear();
        feed.replaceChildren();
        renderPeople();
        renderCounts();
        renderQuestions();
        break;
      case "meeting":
        $("title").textContent = ev.meeting.title;
        ev.meeting.participants.forEach((p, i) => state.people.set(p.id, { ...p, colors: WHO_COLORS[i % WHO_COLORS.length] }));
        renderPeople();
        break;
      case "partial":
      case "utterance":
        state.utterances.set(ev.utterance.id, { ...ev.utterance, final: ev.type === "utterance" });
        keepAtBottom(() => renderUtterance(ev.utterance.id));
        renderPeople();
        break;
      case "card":
        state.cards.set(ev.card.id, ev.card);
        keepAtBottom(() => renderUtterance(ev.card.utteranceId));
        renderCounts();
        renderQuestions();
        break;
      case "remove": // utterance removed (e.g. a "speaking…" placeholder replaced by the transcript)
        state.utterances.delete(ev.utteranceId);
        root.querySelector(`#utt-${CSS.escape(ev.utteranceId)}`)?.remove();
        renderPeople();
        break;
      case "card-remove": {
        const card = state.cards.get(ev.cardId);
        if (!card) break;
        state.cards.delete(ev.cardId);
        renderUtterance(card.utteranceId);
        renderCounts();
        renderQuestions();
        break;
      }
      case "clock":
        $("clock").textContent = clockText(ev.seconds);
        break;
      case "status":
        $("live").classList.toggle("off", ev.state !== "live");
        $("live").title = ev.state === "live" ? "Transcribing" : ev.state === "ended" ? "Meeting ended" : "Paused";
        break;
    }
    // The desktop mockup listens to the same events to highlight the speaker in the call window.
    window.dispatchEvent(new CustomEvent("callcheck:event", { detail: ev }));
  }

  // Live mode (live.js) feeds events in here.
  window.Callcheck = { handle };

  // ---------- demo controls (the buttons live outside the window and may be absent) ----------
  if (!window.CallcheckMock) return; // mock not loaded: events will come from live mode
  const player = window.CallcheckMock.createPlayer(handle);
  window.CallcheckDemo = player; // also driven by the menu of the real Mac window
  const demo = (id) => document.getElementById(id);
  window.addEventListener("callcheck:event", (e) => {
    const toggle = demo("demo-toggle");
    if (e.detail.type !== "status" || !toggle) return;
    toggle.textContent = e.detail.state === "live" ? "Pause" : "Resume";
    toggle.disabled = e.detail.state === "ended";
  });
  demo("demo-toggle")?.addEventListener("click", player.toggle);
  demo("demo-restart")?.addEventListener("click", player.restart);
  demo("demo-all")?.addEventListener("click", player.showAll);
  demo("demo-speed")?.addEventListener("change", (e) => player.setSpeed(Number(e.target.value)));
  // ?all — show the whole meeting at once; ?speed=4 — speed up.
  const params = new URLSearchParams(location.search);
  if (params.has("speed")) {
    player.setSpeed(Number(params.get("speed")) || 1);
    if (demo("demo-speed")) demo("demo-speed").value = params.get("speed");
  }
  player.start();
  if (params.has("all")) player.showAll();
})();
