// MOCK for the v2 UI. No speech recognition, no models, no databases: a scripted call with
// pre-recorded "checks" and a player that feeds it to the UI on a timer, as the same events live mode sends.
// The story follows the pitch deck: a $120k contract and three reasons to sign it.
// All people, figures and company data are fictional sample data.

(() => {
  const MEETING = {
    title: "Vendor contract · $120k",
    participants: [
      { id: "alex", name: "Alex", role: "Sales" },
      { id: "sam", name: "Sam", role: "Finance" },
      { id: "maya", name: "Maya", role: "Legal" },
      { id: "leo", name: "Leo", role: "CEO" },
    ],
  };

  // quote — the verbatim part of the line that gets underlined; delay — seconds until the result arrives.
  const LINES = [
    { who: "leo", text: "Thanks for joining. One decision today: do we sign the $120k annual contract? Give me the reasons." },
    {
      who: "alex",
      text: "First, scale. We already have 364 customers who would be covered from day one.",
      claims: [
        {
          quote: "364 customers",
          claim: "The company has 364 customers",
          delay: 2,
          verdict: "confirmed",
          basis: "internal",
          sourceLabel: "CRM",
          said: "364",
          found: "364",
          topic: "Customers",
          actual: "The CRM lists 364 active customer accounts.",
          questions: [],
          evidence: { source: "CRM, active accounts", columns: ["Segment", "Accounts"], rows: [["Enterprise", "41"], ["Mid-market", "128"], ["Small business", "195"], ["Total", "364"]] },
        },
      ],
    },
    {
      who: "maya",
      text: "Second, the risk is small either way: the maximum GDPR fine is 1% of a company's revenue.",
      claims: [
        {
          quote: "the maximum GDPR fine is 1% of a company's revenue",
          claim: "The maximum GDPR fine is 1% of annual revenue",
          delay: 4,
          verdict: "contradicted",
          basis: "public",
          said: "1%",
          found: "4%",
          topic: "Max GDPR fine",
          actual: "Up to €20 million or 4% of worldwide annual turnover, whichever is higher.",
          questions: ["Where does the 1% cap come from, and does it change our exposure?"],
          evidence: { source: "web", links: [{ title: "Art. 83 GDPR: General conditions for imposing administrative fines", url: "https://gdpr-info.eu/art-83-gdpr/" }] },
        },
      ],
    },
    {
      who: "sam",
      text: "Third, we can afford it. We still have $150k of unallocated budget this quarter.",
      claims: [
        {
          quote: "$150k of unallocated budget",
          claim: "$150k of this quarter's budget is unallocated",
          delay: 3,
          verdict: "contradicted",
          basis: "internal",
          said: "$150k",
          found: "$45k",
          topic: "Free budget",
          actual: "The budget sheet shows $45k left: $105k was committed to the data migration in October.",
          questions: ["Is the $105k migration commitment in your number, Sam?"],
          evidence: { source: "budget sheet, Q4", columns: ["Line", "Amount"], rows: [["Unallocated on Oct 1", "$150k"], ["Data migration (committed)", "−$105k"], ["Left", "$45k"]] },
        },
      ],
    },
    {
      who: "alex",
      text: "And our main competitor signed the same contract last month.",
      claims: [
        {
          quote: "our main competitor signed the same contract last month",
          claim: "An unnamed competitor signed the same contract last month",
          delay: 3,
          verdict: "unverifiable",
          basis: "public",
          said: "",
          found: "",
          topic: "",
          actual: "",
          questions: ["Which competitor?"], // present in the data, deliberately not shown: unverifiable carries no question
          evidence: null,
        },
      ],
    },
    { who: "leo", text: "So one reason out of three holds. Let's fix the budget number before we come back to this." },
  ];

  const WORD_SEC = 0.26;
  const PAUSE_SEC = 1.6;

  function buildTimeline() {
    const events = [];
    let t = 0.8;
    LINES.forEach((line, i) => {
      const id = `u${i + 1}`;
      const words = line.text.split(" ");
      const start = t;
      const utterance = (text) => ({ id, speaker: line.who, text, at: start });
      for (let w = 1; w < words.length; w++) events.push({ t: start + w * WORD_SEC, partial: true, ev: { type: "partial", utterance: utterance(words.slice(0, w).join(" ")) } });
      const end = start + words.length * WORD_SEC;
      events.push({ t: end, ev: { type: "utterance", utterance: utterance(line.text) } });
      (line.claims ?? []).forEach((c, j) => {
        const { delay, ...result } = c;
        const base = { id: `${id}-c${j + 1}`, utteranceId: id, speaker: line.who, quote: c.quote, claim: c.claim, basis: c.basis, sourceLabel: c.sourceLabel, questions: [], evidence: null };
        events.push({ t: end + 0.4, partial: true, ev: { type: "card", card: { ...base, status: "checking" } } });
        events.push({ t: end + 0.4 + delay, ev: { type: "card", card: { ...base, ...result, status: "done", checkSeconds: delay } } });
      });
      t = end + PAUSE_SEC;
    });
    return events.sort((a, b) => a.t - b.t);
  }

  /** Player: feeds script events to handle() according to the "meeting clock". */
  function createPlayer(handle) {
    let timeline = buildTimeline();
    let index = 0;
    let clock = 0;
    let speed = 1;
    let playing = false;
    let timer = null;
    const total = timeline[timeline.length - 1].t;
    const status = () => handle({ type: "status", state: index >= timeline.length ? "ended" : playing ? "live" : "paused" });

    function tick(dt) {
      clock += dt * speed;
      while (index < timeline.length && timeline[index].t <= clock) handle(timeline[index++].ev);
      handle({ type: "clock", seconds: Math.min(clock, total) });
      if (index >= timeline.length) pause();
    }
    function play() {
      if (playing || index >= timeline.length) return;
      playing = true;
      let last = performance.now();
      timer = setInterval(() => {
        const now = performance.now();
        tick((now - last) / 1000);
        last = now;
      }, 100);
      status();
    }
    function pause() {
      playing = false;
      clearInterval(timer);
      status();
    }
    function restart() {
      pause();
      timeline = buildTimeline();
      index = 0;
      clock = 0;
      handle({ type: "reset" });
      handle({ type: "meeting", meeting: MEETING });
      play();
    }
    /** Show the whole meeting at once, without waiting. */
    function showAll() {
      pause();
      for (; index < timeline.length; index++) if (!timeline[index].partial) handle(timeline[index].ev);
      clock = total;
      handle({ type: "clock", seconds: total });
      status();
    }
    return { start: restart, toggle: () => (playing ? pause() : play()), restart, showAll, setSpeed: (s) => (speed = s) };
  }

  window.CallcheckMock = { createPlayer };
})();
