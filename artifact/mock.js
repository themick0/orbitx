// MOCK. No speech recognition, no models, no databases here: just a meeting script
// with pre-recorded "checks" and a player that feeds it to the UI on a timer.
// The UI (app.js) receives the same events the real service will send later:
//   meeting · partial · utterance · card · clock · status · reset
// All people, figures and sources are fictional.

(() => {
  const MEETING = {
    title: "Executive meeting · November results",
    participants: [
      { id: "sergey", name: "Sergey Volkov", role: "CEO" },
      { id: "igor", name: "Igor Sokolov", role: "CRO" },
      { id: "anna", name: "Anna Belova", role: "CFO" },
      { id: "marina", name: "Marina Orlova", role: "CPO" },
      { id: "oleg", name: "Oleg Tarasov", role: "CMO" },
    ],
  };

  // Each line: who spoke, what they said, and which claims in it were "checked".
  // quote — the verbatim part of the line that gets highlighted; delay — seconds until the result arrives.
  const LINES = [
    {
      who: "sergey",
      text: "Colleagues, let's get started. Today we're covering November results and plans for the end of the year. Igor, where did we land on third-quarter revenue?",
    },
    {
      who: "igor",
      text: "We closed the third quarter in great shape: revenue grew thirty percent year over year, and that's excluding one-off deals.",
      claims: [
        {
          quote: "revenue grew thirty percent year over year",
          claim: "Q3 2026 revenue grew 30% versus Q3 2025",
          delay: 5,
          verdict: "contradicted",
          actual: "Growth was 12%, not 30%: ₽365.9M versus ₽326.7M a year earlier.",
          explanation: "No segment grew by more than 12%. The gap is 18 percentage points.",
          questions: [
            "Where does the 30% figure come from? Is it one segment or the whole company?",
            "What would it take to reach the stated growth rate in Q4?",
          ],
          evidence: {
            source: "CRM · revenue by month",
            columns: ["Period", "Revenue, ₽M", "Year over year"],
            rows: [
              ["Q3 2025", "326.7", "—"],
              ["Q3 2026", "365.9", "+12%"],
            ],
          },
        },
      ],
    },
    {
      who: "igor",
      text: "Enterprise churn is stable, about two percent a month, nothing to worry about.",
      claims: [
        {
          quote: "about two percent a month",
          claim: "Monthly Enterprise customer churn is stable at about 2%",
          delay: 6,
          verdict: "contradicted",
          actual: "November churn was 4.1% (15 of 364 customers left). It has risen four months in a row.",
          explanation: "It was two percent until July. Since August, churn has doubled.",
          questions: [
            "Churn has doubled since July — what's driving it?",
            "Who left in October and November, and how much revenue did we lose?",
          ],
          evidence: {
            source: "CRM · customers by month, Enterprise segment",
            columns: ["Month", "Customers at start", "Left", "Churn"],
            rows: [
              ["July", "364", "7", "1.9%"],
              ["August", "367", "9", "2.5%"],
              ["September", "368", "11", "3.0%"],
              ["October", "367", "13", "3.5%"],
              ["November", "364", "15", "4.1%"],
            ],
          },
        },
      ],
    },
    {
      who: "anna",
      text: "One thing to add on November: we hit almost ninety-five percent of the revenue plan.",
      claims: [
        {
          quote: "we hit almost ninety-five percent of the revenue plan",
          claim: "The November 2026 revenue plan was almost 95% met",
          delay: 4,
          verdict: "imprecise",
          actual: "Plan attainment was 91%: ₽133.1M against a plan of ₽146.2M.",
          explanation: "The shortfall is ₽13.1M. It is the worst month of the year for plan attainment.",
          questions: ["Which segment accounts for the ₽13M shortfall?"],
          evidence: {
            source: "Financial reporting · plan vs. actual",
            columns: ["Month", "Actual, ₽M", "Plan, ₽M", "Attainment"],
            rows: [
              ["October", "130.6", "136.0", "96%"],
              ["November", "133.1", "146.2", "91%"],
            ],
          },
        },
      ],
    },
    { who: "sergey", text: "Good. Marina, how are the team and Atlas doing?" },
    {
      who: "marina",
      text: "Engineering now has one hundred forty-two people, and seventeen more positions are open.",
      claims: [
        {
          quote: "one hundred forty-two people, and seventeen more positions are open",
          claim: "Engineering has 142 employees and 17 open positions",
          delay: 3,
          verdict: "confirmed",
          actual: "142 employees and 17 open positions as of the end of November.",
          questions: [],
          evidence: {
            source: "HR system · headcount by department",
            columns: ["Department", "Employees", "Open positions"],
            rows: [["Engineering", "142", "17"]],
          },
        },
      ],
    },
    {
      who: "marina",
      text: "Atlas is on schedule, release on December twentieth, and we're within budget.",
      claims: [
        {
          quote: "is on schedule, release on December twentieth",
          claim: "Project Atlas is on schedule, release on December 20, 2026",
          delay: 5,
          verdict: "contradicted",
          actual: "The tracker forecasts release on February 15, 2027 — 57 days behind plan. Project status: At risk.",
          explanation: "The forecast was updated on December 8, three days ago.",
          questions: [
            "The tracker says February 15. Which date is right?",
            "What can we cut from scope to ship in December?",
          ],
          evidence: {
            source: "Project tracker · Atlas",
            columns: ["Plan", "Forecast", "Status", "Updated"],
            rows: [["Dec 20, 2026", "Feb 15, 2027", "At risk", "Dec 8, 2026"]],
          },
        },
        {
          quote: "we're within budget",
          claim: "Project Atlas is within budget",
          delay: 7,
          verdict: "contradicted",
          actual: "₽94.4M spent against a budget of ₽80M — 118%.",
          explanation: "The overrun is ₽14.4M, and the project isn't finished yet.",
          questions: ["Who approved the ₽14.4M overrun, and how much more will it take to reach release?"],
          evidence: {
            source: "Project tracker · Atlas",
            columns: ["Budget, ₽M", "Spent, ₽M", "Budget used"],
            rows: [["80.0", "94.4", "118%"]],
          },
        },
      ],
    },
    {
      who: "oleg",
      text: "Good news from marketing: customer acquisition cost in the third quarter fell by fifteen percent compared to the second.",
      claims: [
        {
          quote: "customer acquisition cost in the third quarter fell by fifteen percent",
          claim: "Customer acquisition cost in Q3 2026 fell 15% versus Q2",
          delay: 6,
          verdict: "contradicted",
          actual: "Acquisition cost rose 9%: from ₽50.0K to ₽54.5K per customer.",
          explanation: "Spend rose by ₽2.7M, while the number of new customers stayed the same — 600.",
          questions: [
            "Which channel was the 15% drop calculated for?",
            "Why did spend go up while new customers stayed flat?",
          ],
          evidence: {
            source: "Marketing · spend and new customers",
            columns: ["Quarter", "Spend, ₽M", "New customers", "Per customer, ₽K"],
            rows: [
              ["Q2 2026", "30.0", "600", "50.0"],
              ["Q3 2026", "32.7", "600", "54.5"],
            ],
          },
        },
      ],
    },
    {
      who: "oleg",
      text: "And NPS in November was forty-one.",
      claims: [
        {
          quote: "NPS in November was forty-one",
          claim: "NPS for November 2026 is 41",
          delay: 3,
          verdict: "confirmed",
          actual: "NPS for November is 41. It was 44 in October.",
          questions: [],
          evidence: {
            source: "Support · customer surveys",
            columns: ["Month", "NPS"],
            rows: [
              ["October", "44"],
              ["November", "41"],
            ],
          },
        },
      ],
    },
    {
      who: "igor",
      text: "By the way, our main competitor is raising prices by twenty percent in January, so we have room to grow our average deal size.",
      claims: [
        {
          quote: "our main competitor is raising prices by twenty percent in January",
          claim: "The main competitor is raising prices by 20% in January 2027",
          delay: 4,
          verdict: "unverifiable",
          actual: "Internal data has no information on competitor pricing.",
          explanation: "The conclusion about a larger deal size rests on this claim — worth asking for the source.",
          questions: ["Where does the price increase information come from — is there a price list or a link?"],
          evidence: null,
        },
      ],
    },
    { who: "sergey", text: "Got it. Then let's take it in order: churn first, then Atlas." },
  ];

  const WORD_SEC = 0.3; // "speech" speed
  const PAUSE_SEC = 1.3; // pause between lines

  function buildTimeline() {
    const events = [];
    let t = 0.8;
    LINES.forEach((line, i) => {
      const id = `u${i + 1}`;
      const words = line.text.split(" ");
      const start = t;
      const utterance = (text) => ({ id, speaker: line.who, text, at: start });
      words.forEach((_, w) => {
        if (w < words.length - 1) events.push({ t: start + (w + 1) * WORD_SEC, partial: true, ev: { type: "partial", utterance: utterance(words.slice(0, w + 1).join(" ")) } });
      });
      const end = start + words.length * WORD_SEC;
      events.push({ t: end, ev: { type: "utterance", utterance: utterance(line.text) } });
      (line.claims ?? []).forEach((c, j) => {
        const base = { id: `${id}-c${j + 1}`, utteranceId: id, speaker: line.who, quote: c.quote, claim: c.claim, questions: [], evidence: null, saidAt: end };
        events.push({ t: end + 0.5, partial: true, ev: { type: "card", card: { ...base, status: "checking" } } });
        events.push({
          t: end + 0.5 + c.delay,
          ev: { type: "card", card: { ...base, status: "done", verdict: c.verdict, actual: c.actual, explanation: c.explanation, questions: c.questions, evidence: c.evidence, checkSeconds: c.delay } },
        });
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

    return {
      start: restart,
      toggle: () => (playing ? pause() : play()),
      restart,
      showAll,
      setSpeed: (s) => (speed = s),
    };
  }

  window.CallcheckMock = { createPlayer };
})();
