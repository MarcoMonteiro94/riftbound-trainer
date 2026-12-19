/* Proposal mockups for issue #983 — shared board + state + cue preview.
   This is a review artifact: design only, no production code. */

(function () {
  "use strict";

  const ART = "../../../../scripts/play/art/";
  const CARD = {
    annie: {
      name: "Annie - Dark Child",
      src: ART + "large__front__ogs__017__annie-dark-child-starter.webp",
    },
    garen: {
      name: "Garen - Might of Demacia",
      src: ART + "large__front__ogs__023__garen-might-of-demacia-starter.webp",
    },
    merchant: {
      name: "Traveling Merchant",
      src: ART + "large__front__ogn__185__traveling-merchant.webp",
    },
    gust: { name: "Gust", src: ART + "large__front__ogn__169__gust.webp" },
    tibbers: { name: "Tibbers", src: ART + "large__front__ogs__018__tibbers.webp" },
    pouty: { name: "Pouty Poro", src: ART + "large__front__ogn__013__pouty-poro.webp" },
    rearguard: {
      name: "Legion Rearguard",
      src: ART + "large__front__ogn__010__legion-rearguard.webp",
    },
    firestorm: {
      name: "Firestorm",
      src: ART + "large__front__ogs__002__firestorm.webp",
    },
    flash: { name: "Flash", src: ART + "large__front__ogs__011__flash.webp" },
    daring: { name: "Daring Poro", src: ART + "large__front__ogn__210__daring-poro.webp" },
    mystic: { name: "Mystic Poro", src: ART + "large__front__ogn__171__mystic-poro.webp" },
    voidGate: { name: "Void Gate", src: ART + "large__front__ogn__296__void-gate.webp" },
    baronPit: { name: "Baron Pit", src: ART + "large__front__unl__t01__baron-pit.webp" },
  };
  const RUNE_SRC = ART + "large__front__sfd__r01b__fury-rune.webp";

  const ICONS = {
    back: '<path d="m15 18-6-6 6-6"/>',
    speaker:
      '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    muted: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/>',
    sparkles:
      '<path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z"/><path d="m19 15 .8 1.8L21.5 18l-1.7.7L19 21l-.8-2.3-1.7-.7 1.7-1.2L19 15Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    focus:
      '<circle cx="12" cy="12" r="3"/><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/>',
    alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    hourglass:
      '<path d="M6 3h12"/><path d="M6 21h12"/><path d="M7 3v4l5 5-5 5v4"/><path d="M17 3v4l-5 5 5 5v4"/>',
    trophy:
      '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H4v2a4 4 0 0 0 4 4"/><path d="M16 6h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4"/><path d="M8 21h8"/><path d="M10 17h4v4h-4Z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6"/>',
  };

  function icon(name, size, className) {
    const sizeAttr = size || 16;
    const cls = className ? ` class="${className}"` : "";
    return `<svg${cls} viewBox="0 0 24 24" width="${sizeAttr}" height="${sizeAttr}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  // Cue manifest shared by the three options; timbre implementation changes per option.
  const CUE_META = [
    {
      id: "your-turn",
      label: "Your turn",
      desc: "Two rising bell notes when the turn passes to you.",
    },
    {
      id: "your-priority",
      label: "Your Priority",
      desc: "One clear ping when you receive Priority on the Chain.",
    },
    {
      id: "your-focus",
      label: "Your Focus",
      desc: "A mid glass note when Showdown Focus becomes yours.",
    },
    {
      id: "your-decision",
      label: "Your Decision",
      desc: "A double pulse when a decision needs your answer.",
    },
    {
      id: "opponent-pass",
      label: "Opponent passes",
      desc: "A soft low tick when the opponent passes.",
    },
    {
      id: "opponent-play",
      label: "Opponent acts",
      desc: "A quiet paper tick for plays, hides and moves.",
    },
    {
      id: "chain-resolve",
      label: "Chain resolves",
      desc: "A soft descending note when the top item resolves.",
    },
    {
      id: "showdown-open",
      label: "Showdown opens",
      desc: "A muted low thrum when a Showdown starts.",
    },
    {
      id: "result-win",
      label: "Victory",
      desc: "A short resolved arpeggio when you win.",
    },
    {
      id: "result-loss",
      label: "Defeat",
      desc: "Two low notes when the opponent wins.",
    },
    {
      id: "rematch",
      label: "Rematch ready",
      desc: "A soft two-note nudge when the room is ready to rematch.",
    },
  ];

  const CUE_BY_LABEL = Object.fromEntries(CUE_META.map((cue) => [cue.id, cue]));

  const HANDS = {
    turn: [
      { card: CARD.merchant, playable: true },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
    priority: [
      { card: CARD.flash, playable: true },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
    focus: [
      { card: CARD.flash, playable: true },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
    decision: [
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
      { card: CARD.merchant },
    ],
    waiting: [
      { card: CARD.merchant },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
    opponent: [
      { card: CARD.merchant },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
    result: [
      { card: CARD.merchant },
      { card: CARD.tibbers },
      { card: CARD.pouty },
      { card: CARD.daring },
      { card: CARD.mystic },
    ],
  };

  const STATES = {
    turn: {
      key: "turn",
      status: "turn",
      youActive: true,
      oppActive: false,
      youTask: "Your turn",
      oppTask: "Waiting",
      title: "Your turn",
      headline: "Your turn — Main phase",
      detail: "It's your turn. Play a card or End Turn.",
      announcement: "Your turn, Main phase. It's your turn. Play a card or End Turn.",
      chip: "Main phase",
      spotlightTitle: "Your turn",
      spotlightSub: "Turn 3 · Main phase",
      ledgerTitle: "Your turn",
      ledgerSub: "Turn 3 · Main phase",
      ledgerDetail: "Play a card or End Turn.",
      turnNumber: "Turn 3",
      turnDetail: "Your turn · Main phase",
      headerStatus: "Turn 3 · Your turn · Main phase",
      action: { kind: "endTurn", label: "End Turn", icon: "check" },
      phaseLabel: "Main phase · Your turn",
      chain: null,
      showdown: null,
      decision: null,
      result: null,
      cue: "your-turn",
      log: [
        { turn: "Turn 3 · You", text: "You channeled 2 runes." },
        { turn: "Turn 3 · You", text: "You drew 1 card." },
        { turn: "Turn 2 · Bia", text: "Bia ended the turn." },
      ],
    },
    priority: {
      key: "priority",
      status: "priority",
      youActive: true,
      oppActive: false,
      youTask: "Your Priority",
      oppTask: "Waiting",
      title: "You have Priority",
      headline: "You have Priority",
      detail: "You have Priority on the Chain. Respond, or Resolve the top item.",
      announcement:
        "You have Priority. You have Priority on the Chain. Respond, or Resolve the top item.",
      chip: "Chain 1",
      spotlightTitle: "Your Priority",
      spotlightSub: "Turn 3 · Chain 1",
      ledgerTitle: "Your Priority",
      ledgerSub: "Turn 3 · Chain 1",
      ledgerDetail: "Respond, or Resolve the top item.",
      turnNumber: "Turn 3",
      turnDetail: "Chain · Priority: You",
      headerStatus: "Turn 3 · Your Priority · Chain 1",
      action: { kind: "passPriority", label: "Resolve", icon: "check" },
      phaseLabel: "Chain 1 · Your Priority",
      chain: {
        name: "Gust",
        src: CARD.gust.src,
        controller: "Bia",
        state: "Closed · Neutral",
        priority: "You",
        passes: "Bia passed",
      },
      showdown: null,
      decision: null,
      result: null,
      cue: "your-priority",
      log: [
        { turn: "Turn 3 · You", text: "You played Tibbers to Base." },
        { turn: "Turn 3 · Bia", text: "Bia played Gust." },
        { turn: "Turn 3 · Bia", text: "Bia passed Priority." },
      ],
    },
    focus: {
      key: "focus",
      status: "focus",
      youActive: true,
      oppActive: false,
      youTask: "Your Focus",
      oppTask: "Waiting",
      title: "You have Focus",
      headline: "You have Focus",
      detail: "You have Focus in the Showdown. Play a Reaction or Pass Focus.",
      announcement:
        "You have Focus. You have Focus in the Showdown. Play a Reaction or Pass Focus.",
      chip: "Showdown",
      spotlightTitle: "Your Focus",
      spotlightSub: "Showdown · Void Gate",
      ledgerTitle: "Your Focus",
      ledgerSub: "Showdown · Void Gate",
      ledgerDetail: "Play a Reaction or Pass Focus.",
      turnNumber: "Turn 3",
      turnDetail: "Showdown · Focus: You",
      headerStatus: "Turn 3 · Your Focus · Showdown",
      action: { kind: "passFocus", label: "Pass Focus", icon: "check" },
      phaseLabel: "Showdown · Your Focus",
      chain: null,
      showdown: { battlefield: "Void Gate", focus: "you" },
      decision: null,
      result: null,
      cue: "your-focus",
      log: [
        { turn: "Turn 3 · You", text: "You moved Traveling Merchant to Void Gate." },
        { turn: "Turn 3 · Bia", text: "Showdown at Void Gate." },
        { turn: "Turn 3 · Bia", text: "Bia passed Focus." },
      ],
    },
    decision: {
      key: "decision",
      status: "decision",
      youActive: true,
      oppActive: false,
      youTask: "Your decision",
      oppTask: "Waiting",
      title: "Your Decision",
      headline: "Your decision",
      detail: "You have a decision to make. Answer the decision to continue.",
      announcement:
        "Your decision. Annie - Dark Child: ready up to 2 runes. Answer the decision to continue.",
      chip: "Decision",
      spotlightTitle: "Your decision",
      spotlightSub: "Turn 3 · Decision",
      ledgerTitle: "Your decision",
      ledgerSub: "Turn 3 · Decision",
      ledgerDetail: "Answer the decision to continue.",
      turnNumber: "Turn 3",
      turnDetail: "Decision · Waiting for you",
      headerStatus: "Turn 3 · Your decision",
      action: null,
      phaseLabel: "Decision · Your answer",
      chain: null,
      showdown: null,
      decision: {
        title: "Annie - Dark Child: ready up to 2 runes",
        question: "Choose up to 2 runes to ready.",
        options: [
          { label: "Fury Rune #1", pressed: true },
          { label: "Fury Rune #2", pressed: false },
        ],
        confirm: "Confirm",
      },
      result: null,
      cue: "your-decision",
      log: [
        { turn: "Turn 3 · You", text: "You ended the turn." },
        { turn: "Turn 3 · You", text: "Annie - Dark Child asks a question." },
        { turn: "Turn 3 · Bia", text: "Bia is waiting." },
      ],
    },
    waiting: {
      key: "waiting",
      status: "turn",
      youActive: false,
      oppActive: true,
      youTask: "Waiting",
      oppTask: "Taking the turn",
      title: "Waiting for Bia",
      headline: "Waiting for Bia",
      detail: "Bia has the turn. The table updates when Bia acts.",
      announcement: "Waiting for Bia. Bia has the turn. The table updates when Bia acts.",
      chip: "Waiting",
      spotlightTitle: "Waiting for Bia",
      spotlightSub: "Turn 3 · Bia's turn",
      ledgerTitle: "Waiting for Bia",
      ledgerSub: "Turn 3 · Bia's turn",
      ledgerDetail: "The table updates when Bia acts.",
      turnNumber: "Turn 3",
      turnDetail: "Bia's turn · Main phase",
      headerStatus: "Turn 3 · Bia's turn · Main phase",
      action: null,
      phaseLabel: "Main phase · Bia",
      chain: null,
      showdown: null,
      decision: null,
      result: null,
      cue: null,
      log: [
        { turn: "Turn 3 · You", text: "You played Tibbers to Base." },
        { turn: "Turn 3 · You", text: "You ended the turn." },
        { turn: "Turn 3 · Bia", text: "Bia is taking the turn." },
      ],
    },
    opponent: {
      key: "opponent",
      status: "turn",
      youActive: false,
      oppActive: true,
      youTask: "Waiting",
      oppTask: "Passed",
      title: "Waiting for Bia",
      headline: "Waiting for Bia",
      detail: "Bia passed Priority. The table updates as the Chain resolves.",
      announcement:
        "Waiting for Bia. Bia passed Priority. The table updates as the Chain resolves.",
      chip: "Opponent passed",
      spotlightTitle: "Waiting for Bia",
      spotlightSub: "Bia passed Priority",
      ledgerTitle: "Waiting for Bia",
      ledgerSub: "Bia passed Priority",
      ledgerDetail: "The table updates as the Chain resolves.",
      turnNumber: "Turn 3",
      turnDetail: "Bia's turn · Chain resolving",
      headerStatus: "Turn 3 · Bia passed Priority",
      action: null,
      phaseLabel: "Chain resolving · Bia",
      chain: null,
      showdown: null,
      decision: null,
      result: null,
      cue: "opponent-pass",
      log: [
        { turn: "Turn 3 · You", text: "You played Tibbers to Base." },
        { turn: "Turn 3 · Bia", text: "Bia passed Priority." },
        { turn: "Turn 3 · Bia", text: "The top item is resolving." },
      ],
    },
    result: {
      key: "result",
      status: "finished",
      youActive: false,
      oppActive: false,
      youTask: "Victory",
      oppTask: "Defeat",
      title: "Victory",
      headline: "Victory",
      detail: "You reached 8 points first. Bia is ready for a rematch.",
      announcement: "Victory. You reached 8 points first. Bia is ready for a rematch.",
      chip: "Match complete",
      spotlightTitle: "Victory",
      spotlightSub: "8 – 5 · First to 8",
      ledgerTitle: "Victory",
      ledgerSub: "8 – 5 · First to 8",
      ledgerDetail: "The result is final for both players.",
      turnNumber: "Game over",
      turnDetail: "Victory · 8 – 5",
      headerStatus: "Game over · You win 8 – 5",
      action: null,
      phaseLabel: "Match complete",
      chain: null,
      showdown: null,
      decision: null,
      result: {
        kicker: "Match complete",
        title: "Victory",
        text: "You reached 8 points first. Bia is ready for a rematch.",
      },
      cue: "result-win",
      log: [
        { turn: "Turn 4 · You", text: "You conquered Void Gate." },
        { turn: "Turn 4 · You", text: "You reached 8 points." },
        { turn: "Turn 4", text: "The match ended." },
      ],
    },
  };

  const STATE_ORDER = ["turn", "priority", "focus", "decision", "waiting", "opponent", "result"];
  const DEMO_LABELS = {
    turn: "Your turn",
    priority: "Your Priority",
    focus: "Your Focus",
    decision: "Your decision",
    waiting: "Waiting for Bia",
    opponent: "Opponent passes",
    result: "Result",
  };
  const OPTION_LABELS = {
    a: "Option A · Focus Rail",
    b: "Option B · Spotlight",
    c: "Option C · Quiet Ledger",
  };

  const params = new URLSearchParams(window.location.search);
  const option = ["a", "b", "c"].includes(document.body.dataset.option)
    ? document.body.dataset.option
    : "a";
  const capture = params.get("capture") === "1";
  document.documentElement.dataset.capture = capture ? "1" : "0";
  const initialTheme = params.get("theme") === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = initialTheme;
  let currentStateKey = STATES[params.get("state")] ? params.get("state") : "turn";

  // ---------- persistent settings (same idea as music-store) ----------
  const KEYS = {
    enabled: "riftbound.cues.enabled",
    volume: "riftbound.cues.volume",
    haptics: "riftbound.cues.haptics",
  };
  const DEFAULT_VOLUME = 0.4;
  const HAPTIC_PATTERNS = {
    "your-turn": [24, 70, 24],
    "your-priority": [18, 60, 18],
    "your-focus": [22, 70, 22],
    "your-decision": [30, 60, 30, 60, 30],
    "opponent-pass": [12],
    "opponent-play": [10],
    "chain-resolve": [16, 50, 16],
    "showdown-open": [40],
    "result-win": [30, 60, 30, 60, 60],
    "result-loss": [60],
    rematch: [20, 60, 20],
  };

  function readEnabled() {
    try {
      return window.localStorage.getItem(KEYS.enabled) !== "false";
    } catch {
      return true;
    }
  }
  function readVolume() {
    try {
      const raw = window.localStorage.getItem(KEYS.volume);
      const value = raw === null ? DEFAULT_VOLUME : Number(raw);
      return Number.isFinite(value)
        ? Math.min(1, Math.max(0, Math.round(value * 100) / 100))
        : DEFAULT_VOLUME;
    } catch {
      return DEFAULT_VOLUME;
    }
  }
  function readHaptics() {
    try {
      return window.localStorage.getItem(KEYS.haptics) === "true";
    } catch {
      return false;
    }
  }
  function writePref(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Storage can be unavailable; the choice still holds for this page.
    }
  }

  const prefs = {
    enabled: readEnabled(),
    volume: readVolume(),
    haptics: readHaptics(),
  };

  // ---------- WebAudio cue preview (synth only; no asset downloads) ----------
  let audioContext = null;
  let audioUnlocked = false;
  let lastCueText = "—";
  let lastCueId = "";

  function ensureAudio() {
    if (audioContext !== null) return audioContext;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      audioContext = new AudioCtor();
    } catch {
      audioContext = null;
    }
    return audioContext;
  }

  function unlockAudio() {
    const ctx = ensureAudio();
    if (ctx !== null && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    audioUnlocked = true;
    renderAudioStatus();
  }

  window.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
  window.addEventListener("keydown", unlockAudio, { capture: true, passive: true });
  window.addEventListener("touchstart", unlockAudio, { capture: true, passive: true });

  function envelopeGain(ctx, start, peak, attack, decay) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    gain.connect(ctx.destination);
    return gain;
  }

  function tone(ctx, start, frequency, duration, peak, type, attack) {
    const osc = ctx.createOscillator();
    const gain = envelopeGain(ctx, start, peak, attack || 0.008, duration);
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(frequency, start);
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + (attack || 0.008) + duration + 0.03);
  }

  function noiseTick(ctx, start, duration, peak, frequency) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / length);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(frequency || 1400, start);
    filter.Q.setValueAtTime(1.4, start);
    const gain = envelopeGain(ctx, start, peak, 0.004, duration);
    source.connect(filter);
    filter.connect(gain);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  // Option-specific cue recipes. Each recipe is a function (ctx, t0, master).
  const RECIPES = {
    a: {
      // Table Bell: warm sine/triangle partials, D-major pentatonic.
      "your-turn": (ctx, t, m) => {
        tone(ctx, t, 293.66, 0.34, 0.24 * m, "sine");
        tone(ctx, t + 0.13, 440, 0.42, 0.22 * m, "triangle");
      },
      "your-priority": (ctx, t, m) => {
        tone(ctx, t, 587.33, 0.38, 0.22 * m, "sine");
        tone(ctx, t, 880, 0.26, 0.08 * m, "sine");
      },
      "your-focus": (ctx, t, m) => {
        tone(ctx, t, 659.25, 0.36, 0.2 * m, "triangle");
        tone(ctx, t + 0.06, 987.77, 0.24, 0.07 * m, "sine");
      },
      "your-decision": (ctx, t, m) => {
        tone(ctx, t, 440, 0.16, 0.22 * m, "triangle");
        tone(ctx, t + 0.12, 659.25, 0.28, 0.24 * m, "triangle");
      },
      "opponent-pass": (ctx, t, m) => {
        tone(ctx, t, 196, 0.22, 0.14 * m, "sine");
      },
      "opponent-play": (ctx, t, m) => {
        noiseTick(ctx, t, 0.045, 0.08 * m, 1300);
      },
      "chain-resolve": (ctx, t, m) => {
        tone(ctx, t, 392, 0.22, 0.15 * m, "sine");
        tone(ctx, t + 0.1, 293.66, 0.28, 0.13 * m, "sine");
      },
      "showdown-open": (ctx, t, m) => {
        tone(ctx, t, 146.83, 0.5, 0.18 * m, "triangle");
        tone(ctx, t, 220, 0.34, 0.08 * m, "sine");
      },
      "result-win": (ctx, t, m) => {
        [587.33, 739.99, 880, 1174.66].forEach((f, index) =>
          tone(ctx, t + index * 0.1, f, 0.34, 0.2 * m, "triangle"),
        );
      },
      "result-loss": (ctx, t, m) => {
        tone(ctx, t, 329.63, 0.28, 0.18 * m, "sine");
        tone(ctx, t + 0.16, 220, 0.38, 0.16 * m, "sine");
      },
      rematch: (ctx, t, m) => {
        tone(ctx, t, 440, 0.2, 0.16 * m, "sine");
        tone(ctx, t + 0.1, 587.33, 0.26, 0.16 * m, "sine");
      },
    },
    b: {
      // Rift Motif: brighter glass/pluck phrases, each event has its own interval shape.
      "your-turn": (ctx, t, m) => {
        [293.66, 440, 587.33].forEach((f, index) =>
          tone(ctx, t + index * 0.1, f, 0.32, 0.2 * m, "triangle"),
        );
        noiseTick(ctx, t, 0.03, 0.04 * m, 2600);
      },
      "your-priority": (ctx, t, m) => {
        tone(ctx, t, 440, 0.2, 0.19 * m, "triangle");
        tone(ctx, t + 0.09, 659.25, 0.36, 0.18 * m, "sine");
      },
      "your-focus": (ctx, t, m) => {
        tone(ctx, t, 523.25, 0.3, 0.18 * m, "triangle");
        tone(ctx, t + 0.05, 783.99, 0.3, 0.12 * m, "triangle");
      },
      "your-decision": (ctx, t, m) => {
        tone(ctx, t, 659.25, 0.13, 0.2 * m, "triangle");
        tone(ctx, t + 0.11, 880, 0.13, 0.2 * m, "triangle");
        tone(ctx, t + 0.24, 659.25, 0.26, 0.18 * m, "sine");
      },
      "opponent-pass": (ctx, t, m) => {
        tone(ctx, t, 164.81, 0.24, 0.14 * m, "sine");
        noiseTick(ctx, t, 0.035, 0.05 * m, 900);
      },
      "opponent-play": (ctx, t, m) => {
        noiseTick(ctx, t, 0.055, 0.09 * m, 1100);
      },
      "chain-resolve": (ctx, t, m) => {
        tone(ctx, t, 349.23, 0.18, 0.14 * m, "triangle");
        tone(ctx, t + 0.12, 293.66, 0.2, 0.13 * m, "sine");
        tone(ctx, t + 0.24, 220, 0.3, 0.11 * m, "sine");
      },
      "showdown-open": (ctx, t, m) => {
        tone(ctx, t, 130.81, 0.55, 0.2 * m, "sawtooth");
        tone(ctx, t, 196, 0.32, 0.09 * m, "triangle");
      },
      "result-win": (ctx, t, m) => {
        [440, 554.37, 659.25, 880, 1108.73].forEach((f, index) =>
          tone(ctx, t + index * 0.09, f, 0.36, 0.2 * m, "triangle"),
        );
      },
      "result-loss": (ctx, t, m) => {
        tone(ctx, t, 293.66, 0.24, 0.17 * m, "triangle");
        tone(ctx, t + 0.15, 233.08, 0.3, 0.15 * m, "sine");
        tone(ctx, t + 0.3, 174.61, 0.42, 0.14 * m, "sine");
      },
      rematch: (ctx, t, m) => {
        [523.25, 659.25].forEach((f, index) =>
          tone(ctx, t + index * 0.11, f, 0.28, 0.17 * m, "triangle"),
        );
      },
    },
    c: {
      // Wood & Glass: short woodblock ticks and very soft pings.
      "your-turn": (ctx, t, m) => {
        noiseTick(ctx, t, 0.035, 0.08 * m, 2200);
        tone(ctx, t + 0.09, 523.25, 0.22, 0.13 * m, "sine");
      },
      "your-priority": (ctx, t, m) => {
        noiseTick(ctx, t, 0.03, 0.07 * m, 2400);
        tone(ctx, t + 0.04, 698.46, 0.2, 0.13 * m, "sine");
      },
      "your-focus": (ctx, t, m) => {
        noiseTick(ctx, t, 0.03, 0.07 * m, 2600);
        tone(ctx, t + 0.04, 783.99, 0.2, 0.12 * m, "sine");
      },
      "your-decision": (ctx, t, m) => {
        noiseTick(ctx, t, 0.03, 0.08 * m, 2000);
        noiseTick(ctx, t + 0.1, 0.03, 0.08 * m, 2400);
        tone(ctx, t + 0.1, 659.25, 0.24, 0.13 * m, "sine");
      },
      "opponent-pass": (ctx, t, m) => {
        noiseTick(ctx, t, 0.03, 0.06 * m, 700);
      },
      "opponent-play": (ctx, t, m) => {
        noiseTick(ctx, t, 0.04, 0.07 * m, 1000);
      },
      "chain-resolve": (ctx, t, m) => {
        tone(ctx, t, 440, 0.16, 0.1 * m, "sine");
        noiseTick(ctx, t + 0.08, 0.025, 0.05 * m, 1800);
      },
      "showdown-open": (ctx, t, m) => {
        noiseTick(ctx, t, 0.06, 0.1 * m, 420);
        tone(ctx, t + 0.08, 196, 0.4, 0.12 * m, "sine");
      },
      "result-win": (ctx, t, m) => {
        [523.25, 659.25, 783.99].forEach((f, index) => {
          noiseTick(ctx, t + index * 0.11, 0.025, 0.05 * m, 2200 + index * 250);
          tone(ctx, t + index * 0.11 + 0.02, f, 0.28, 0.14 * m, "sine");
        });
      },
      "result-loss": (ctx, t, m) => {
        noiseTick(ctx, t, 0.04, 0.07 * m, 600);
        tone(ctx, t + 0.1, 246.94, 0.3, 0.11 * m, "sine");
      },
      rematch: (ctx, t, m) => {
        noiseTick(ctx, t, 0.03, 0.06 * m, 2300);
        tone(ctx, t + 0.05, 587.33, 0.22, 0.12 * m, "sine");
      },
    },
  };

  function playCue(cueId, options) {
    const meta = CUE_BY_LABEL[cueId];
    if (!meta) return;
    const opts = options || {};
    const now = new Date();
    const stamp = now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    lastCueText = `${meta.label} · ${stamp}`;
    lastCueId = cueId;
    const table = document.querySelector('[data-testid="match-table"]');
    if (table) table.dataset.lastCue = cueId;
    window.dispatchEvent(new CustomEvent("riftbound:cue", { detail: { cue: cueId, option } }));

    if (prefs.haptics && typeof navigator.vibrate === "function") {
      const pattern = HAPTIC_PATTERNS[cueId];
      if (pattern) {
        try {
          navigator.vibrate(pattern);
        } catch {
          // Vibration can be refused; sound and visuals still carry the cue.
        }
      }
    }

    if (prefs.enabled && prefs.volume > 0) {
      const ctx = prefs.enabled ? ensureAudio() : null;
      if (ctx !== null) {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const recipe = (RECIPES[option] || RECIPES.a)[cueId];
        if (recipe) {
          const master = prefs.volume * 0.55;
          recipe(ctx, ctx.currentTime + 0.01, master);
        }
      }
    }
    if (opts.force || !capture) renderCueLog();
  }

  function fireStateCue(state) {
    if (state.cue) playCue(state.cue);
    else {
      lastCueText = "— (no cue: waiting state)";
      lastCueId = "";
      const table = document.querySelector('[data-testid="match-table"]');
      if (table) table.dataset.lastCue = "";
      renderCueLog();
    }
  }

  function renderCueLog() {
    const el = document.querySelector('[data-testid="cue-last"]');
    if (el) el.textContent = lastCueText;
  }

  function renderAudioStatus() {
    const el = document.querySelector('[data-testid="audio-status"]');
    if (!el) return;
    if (!prefs.enabled) el.textContent = "Sound cues are off. Turn them on to preview cues.";
    else if (audioUnlocked) el.textContent = "Audio ready. Cues play on focus changes.";
    else el.textContent = "Audio locked — tap or press any key to unlock cues.";
  }

  function syncSettingsUi() {
    const toggle = document.querySelector('[data-testid="cue-toggle"]');
    if (toggle) toggle.setAttribute("aria-checked", prefs.enabled ? "true" : "false");
    const volume = document.querySelector('[data-testid="cue-volume"]');
    if (volume) volume.value = String(Math.round(prefs.volume * 100));
    const output = document.querySelector('[data-testid="cue-volume-output"]');
    if (output) output.textContent = `${Math.round(prefs.volume * 100)}%`;
    const haptics = document.querySelector('[data-testid="cue-haptics"]');
    if (haptics) {
      haptics.setAttribute("aria-checked", prefs.haptics ? "true" : "false");
      haptics.hidden = option === "a";
    }
    renderAudioStatus();
    renderCueLog();
    const soundBtn = document.querySelector('[data-testid="cue-settings-toggle"]');
    if (soundBtn) {
      soundBtn.innerHTML = `${icon(prefs.enabled ? "speaker" : "muted", 17)}<span class="sr-only">Sound cues</span>`;
      soundBtn.setAttribute("aria-label", prefs.enabled ? "Sound cues on" : "Sound cues muted");
    }
  }

  // ---------- rendering ----------
  function gameCard(card, extraAttr) {
    return `<div class="card" ${extraAttr || ""} title="${card.name}"><div class="card-art"><img src="${card.src}" alt="" loading="eager"></div><span class="card-cap">${card.name}</span></div>`;
  }

  function handCard(entry) {
    const card = entry.card;
    return `<div class="hand-card" role="listitem" aria-label="${card.name}" data-playable="${entry.playable ? "true" : "false"}"><div class="card-art"><img src="${card.src}" alt="" loading="eager"></div><span class="hand-cap">${card.name}</span></div>`;
  }

  function chainMarkup(state) {
    if (!state.chain) return "";
    const chain = state.chain;
    return `<section class="panel-section chain-panel" aria-label="Chain" data-testid="chain-panel">
      <h2 class="panel-title">Chain <span aria-hidden="true">1</span></h2>
      <div class="chain-card">
        <span class="chain-art"><img src="${chain.src}" alt="" loading="eager"></span>
        <div class="chain-info">
          <p class="chain-name">${chain.name}</p>
          <p class="chain-line">Controller: ${chain.controller}</p>
          <p class="chain-line" data-you="true">Priority: ${chain.priority}</p>
          <p class="chain-line">${chain.passes}</p>
          <p class="chain-line">${chain.state}</p>
        </div>
      </div>
    </section>`;
  }

  function decisionMarkup(state, variant) {
    if (!state.decision) return "";
    const decision = state.decision;
    const alert =
      option === "c"
        ? `<p class="decision-alert" role="alert">${icon("alert", 14)}<span>Your decision — answer to continue.</span></p>`
        : "";
    const optionsMarkup = decision.options
      .map(
        (opt) =>
          `<button type="button" class="decision-option" aria-pressed="${opt.pressed ? "true" : "false"}">${opt.label}</button>`,
      )
      .join("");
    if (variant === "sheet") {
      return `<section class="decision-sheet" data-open="true" aria-label="Decision" data-testid="decision-sheet">
        <div class="decision-sheet-head">
          <h2 class="decision-sheet-title">Decision</h2>
          <span class="focus-chip">${state.chip}</span>
        </div>
        ${alert}
        <p class="decision-question">${decision.title}</p>
        <p class="decision-question">${decision.question}</p>
        <div class="decision-options">${optionsMarkup}</div>
        <div class="decision-actions">
          <button type="button" class="decision-confirm" data-action="confirm" data-cued="true">${icon("check", 14)}<span>${decision.confirm}</span></button>
        </div>
      </section>`;
    }
    return `<section class="panel-section decision-card" aria-label="Decision" data-testid="decision-panel">
      <h2 class="panel-title">Decision</h2>
      ${alert}
      <p class="decision-question">${decision.title}</p>
      <p class="decision-question">${decision.question}</p>
      <div class="decision-options">${optionsMarkup}</div>
      <div class="decision-actions">
        <button type="button" class="decision-confirm" data-action="confirm" data-cued="true">${icon("check", 14)}<span>${decision.confirm}</span></button>
      </div>
    </section>`;
  }

  function headerStatusMarkup(state) {
    if (option === "a") {
      return `<span class="status-plain">${state.headerStatus}</span>`;
    }
    if (option === "b") {
      return `<span class="spotlight-chip" data-you="${state.youActive ? "true" : "false"}">
        <span class="spotlight-icon">${icon(state.key === "waiting" || state.key === "opponent" || state.key === "result" ? (state.key === "result" ? "trophy" : "hourglass") : state.key === "decision" ? "alert" : state.key === "priority" ? "layers" : state.key === "focus" ? "focus" : "sparkles", 15)}</span>
        <span class="spotlight-copy"><span class="spotlight-title">${state.spotlightTitle}</span><span class="spotlight-sub">${state.spotlightSub}</span></span>
      </span>`;
    }
    return `<span class="ledger-status" data-you="${state.youActive ? "true" : "false"}">
      <span class="ledger-icon">${icon(state.key === "waiting" || state.key === "opponent" || state.key === "result" ? (state.key === "result" ? "trophy" : "hourglass") : state.key === "decision" ? "alert" : state.key === "priority" ? "layers" : state.key === "focus" ? "focus" : "sparkles", 15)}</span>
      <span class="ledger-copy"><span class="ledger-title">${state.ledgerTitle}</span><span class="ledger-sub">${state.ledgerSub}</span></span>
    </span>`;
  }

  function focusRailMarkup(state) {
    if (option !== "a") return "";
    const iconName =
      state.key === "decision"
        ? "alert"
        : state.key === "priority"
          ? "layers"
          : state.key === "focus"
            ? "focus"
            : state.key === "result"
              ? "trophy"
              : state.key === "waiting" || state.key === "opponent"
                ? "hourglass"
                : "sparkles";
    return `<div class="focus-rail" role="status" aria-live="polite" data-you="${state.youActive ? "true" : "false"}" data-cued="true" data-testid="focus-rail">
      <span class="focus-rail-icon">${icon(iconName, 18)}</span>
      <div class="focus-rail-copy">
        <p class="focus-rail-title">${state.headline}</p>
        <p class="focus-rail-detail">${state.detail}</p>
      </div>
      <span class="focus-chip">${state.chip}</span>
    </div>`;
  }

  function panelMarkup(state) {
    let focusBlock = "";
    if (option === "b") {
      const iconName =
        state.key === "decision"
          ? "alert"
          : state.key === "priority"
            ? "layers"
            : state.key === "focus"
              ? "focus"
              : state.key === "result"
                ? "trophy"
                : state.key === "waiting" || state.key === "opponent"
                  ? "hourglass"
                  : "sparkles";
      focusBlock = `<section class="focus-hero" data-you="${state.youActive ? "true" : "false"}" aria-label="Focus">
        <div class="focus-hero-head"><span class="focus-hero-icon">${icon(iconName, 16)}</span><span class="focus-hero-kicker">Focus</span></div>
        <h2 class="focus-hero-title">${state.title}</h2>
        <p class="focus-hero-detail">${state.detail}</p>
        <p class="focus-hero-hint">${state.key === "waiting" || state.key === "opponent" ? "You'll get Priority if Bia passes." : state.key === "decision" ? "Answer the decision to continue." : state.key === "focus" ? "Play a Reaction or Pass Focus." : state.key === "priority" ? "Respond, or Resolve the top item." : state.key === "turn" ? "Play a card or End Turn." : "Rematch or leave when you're ready."}</p>
      </section>`;
    }
    if (option === "c") {
      focusBlock = `<section class="ledger-panel" aria-label="Focus ledger">
        <div class="ledger-row" data-you="${state.youActive ? "true" : "false"}">
          <span class="ledger-who">You</span>
          <span class="ledger-body"><span class="ledger-state">${state.key === "result" ? state.result.title : state.youTask === "Waiting" ? "Waiting" : state.title}</span><span class="ledger-detail">${state.key === "result" ? state.result.text : state.youActive ? state.detail : "The table updates when Bia acts."}</span></span>
        </div>
        <div class="ledger-row" data-you="${state.oppActive ? "true" : "false"}">
          <span class="ledger-who">Bia</span>
          <span class="ledger-body"><span class="ledger-state">${state.oppActive ? state.oppTask : state.oppTask}</span><span class="ledger-detail">${state.oppActive ? "Bia has the turn." : "Waiting for you."}</span></span>
        </div>
      </section>`;
    }
    const logMarkup = state.log
      .map((entry) => `<li><span class="log-turn">${entry.turn}</span> ${entry.text}</li>`)
      .join("");
    const activeChain = state.chain && option === "b" ? "" : chainMarkup(state);
    return `<aside class="panel" aria-label="Match panel" data-area="panel">
      <div class="panel-head">
        <h2 class="panel-turn">${state.turnNumber}</h2>
        <p class="panel-turn-detail">${state.turnDetail}</p>
      </div>
      ${focusBlock}
      ${activeChain}
      ${state.chain && option === "b" ? chainMarkup(state) : ""}
      ${decisionMarkup(state, "panel")}
      <section class="panel-section log-section" aria-label="Turn log" data-testid="log-section">
        <h2 class="panel-title">Turn log</h2>
        <ul class="log-list">${logMarkup}</ul>
      </section>
    </aside>`;
  }

  function actionMarkup(state) {
    if (!state.action) {
      if (state.key === "decision") {
        return `<div class="action-col">
          <div class="action-dock" aria-hidden="true"></div>
          <p class="phase-label">${state.phaseLabel}</p>
        </div>`;
      }
      return `<div class="action-col">
        <button type="button" class="action-btn" data-empty="true" disabled>${state.key === "result" ? "Match over" : "Waiting"}</button>
        <p class="phase-label">${state.phaseLabel}</p>
      </div>`;
    }
    return `<div class="action-col">
      <button type="button" class="action-btn" data-kind="${state.action.kind}" data-cued="true" data-action="${state.action.kind}" data-testid="primary-action">${icon(state.action.icon || "check", 14)}<span>${state.action.label}</span></button>
      <p class="phase-label">${state.phaseLabel}</p>
    </div>`;
  }

  function battlefieldMarkup(state) {
    const focusState =
      state.key === "focus"
        ? "Contested · Focus: You"
        : state.key === "waiting" || state.key === "opponent"
          ? "Contested · Focus: Bia"
          : "Uncontrolled";
    const contested = state.key === "focus" || state.key === "waiting" || state.key === "opponent";
    const units =
      state.key === "focus"
        ? `<div class="bf-units">${battlefieldUnit(CARD.merchant, "You")}${battlefieldUnit(CARD.pouty, "Bia")}</div>`
        : state.key === "waiting" || state.key === "opponent"
          ? `<div class="bf-units">${battlefieldUnit(CARD.pouty, "Bia")}</div>`
          : "";
    return `<div class="battlefields" data-area="battlefields">
      <div class="bf" data-contested="${contested ? "true" : "false"}" data-battlefield-id="void-gate">
        <div class="bf-head"><h2 class="bf-name">Void Gate</h2><span class="bf-state">${focusState}</span></div>
        <div class="bf-body">
          <div class="bf-card"><img src="${CARD.voidGate.src}" alt="Void Gate" loading="eager"></div>
          ${units}
        </div>
        <p class="bf-foot">Units can move here from anywhere.</p>
      </div>
      <div class="bf" data-contested="false" data-battlefield-id="baron-pit">
        <div class="bf-head"><h2 class="bf-name">Baron Pit</h2><span class="bf-state">Uncontrolled</span></div>
        <div class="bf-body">
          <div class="bf-card"><img src="${CARD.baronPit.src}" alt="Baron Pit" loading="eager"></div>
        </div>
        <p class="bf-foot">2 points on Hold.</p>
      </div>
    </div>`;
  }

  function battlefieldUnit(card, owner) {
    return `<span class="bf-unit" title="${card.name} · ${owner}"><img src="${card.src}" alt="${card.name}" loading="eager"></span>`;
  }

  function runeMarkup() {
    return `<span class="card" title="Fury Rune"><div class="card-art"><img src="${RUNE_SRC}" alt="" loading="eager"></div><span class="card-cap">Fury Rune</span></span>`;
  }

  function renderGame(state) {
    const hand = HANDS[state.key] || HANDS.turn;
    const handMarkup = hand.map(handCard).join("");
    const resultOverlay =
      state.result !== null
        ? `<div class="result-layer" role="dialog" aria-label="Match result" data-testid="game-result">
            <div class="result-card">
              <p class="result-kicker">${state.result.kicker}</p>
              <h2 class="result-title">${state.result.title}</h2>
              <p class="result-text">${state.result.text}</p>
              <div class="decision-actions">
                <button type="button" class="decision-confirm" data-action="rematch" data-cued="true">${icon("check", 14)}<span>Rematch</span></button>
                <button type="button" class="decision-option">Leave room</button>
              </div>
            </div>
          </div>`
        : "";
    const liveText =
      option === "a"
        ? ""
        : `<div class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="cue-live">${state.announcement}</div>`;
    return `<main class="table" data-testid="match-table" data-state="${state.key}" data-last-cue="${lastCueId}">
      <header class="header" data-testid="match-header">
        <button type="button" class="back" aria-label="Leave match">${icon("back", 16)}<span>Leave</span></button>
        <h1 class="title">Online</h1>
        <div class="header-status" data-testid="header-status">${headerStatusMarkup(state)}</div>
        <div class="score" aria-label="Score: You 0, Bia 0">
          <span class="score-who">You</span><b class="score-value">0</b>
          <span class="score-sep" aria-hidden="true">–</span>
          <b class="score-value">0</b><span class="score-who">Bia</span>
          <span class="victory">First to 8</span>
        </div>
        <span class="source">Room 7K2M · Seed 7</span>
        <button type="button" class="icon-btn" data-cue-open="true" data-testid="cue-settings-toggle" aria-label="${prefs.enabled ? "Sound cues on" : "Sound cues muted"}" aria-haspopup="dialog" aria-expanded="false">${icon(prefs.enabled ? "speaker" : "muted", 17)}<span class="sr-only">Sound cues</span></button>
      </header>
      ${focusRailMarkup(state)}
      ${liveText}
      <div class="body">
        <div class="field" data-area="field" data-turn="${state.youActive ? "self" : state.oppActive ? "other" : "none"}">
          <div class="side opponent" data-area="opponent" data-active="${state.oppActive ? "true" : "false"}">
            <div class="side-main">
              <div class="plate opponent" data-testid="player-plate-opponent" data-active="${state.oppActive ? "true" : "false"}" role="group" aria-label="Bia${state.oppActive ? ", taking the turn" : ""}">
                <span class="plate-name">Bia</span>
                <span class="plate-task">${state.oppTask}</span>
                <span class="plate-clock">1:42</span>
              </div>
              <div class="zone base" aria-label="Bia's Base">
                <span class="zone-label">Base</span>
                <div class="card-row">${gameCard(CARD.rearguard)}${gameCard(CARD.pouty)}</div>
              </div>
              <div class="zone runes"><span class="zone-label">Runes</span><div class="card-row">${runeMarkup()}</div></div>
              <div class="zone identity"><span class="zone-label">Legend</span><div class="card-row">${gameCard(CARD.garen)}</div></div>
            </div>
          </div>
          ${battlefieldMarkup(state)}
          <div class="side you" data-area="you" data-active="${state.youActive ? "true" : "false"}">
            <div class="side-main">
              <div class="plate" data-testid="player-plate-you" data-active="${state.youActive ? "true" : "false"}" role="group" aria-label="You${state.youActive ? ", taking the turn" : ""}">
                <span class="plate-name">You</span>
                <span class="plate-task">${state.youTask}</span>
                <span class="plate-clock">1:58</span>
              </div>
              <div class="zone base" aria-label="Your Base">
                <span class="zone-label">Base</span>
                <div class="card-row">${gameCard(CARD.merchant)}</div>
              </div>
              <div class="zone runes"><span class="zone-label">Runes</span><div class="card-row">${runeMarkup()}${runeMarkup()}</div></div>
              <div class="zone identity"><span class="zone-label">Legend</span><div class="card-row">${gameCard(CARD.annie)}</div></div>
              ${actionMarkup(state)}
            </div>
            <div class="hand" data-area="hand" role="list" aria-label="Cards in your hand">${handMarkup}</div>
          </div>
        </div>
        ${panelMarkup(state)}
      </div>
      <nav class="rail-nav" aria-label="Board rail" data-testid="board-rail">
        <button type="button" class="rail-btn">Log</button>
        <button type="button" class="rail-btn">Leave</button>
      </nav>
      ${decisionMarkup(state, "sheet")}
      ${resultOverlay}
    </main>`;
  }

  function syncDecisionRoom() {
    const root = document.querySelector("#match-root");
    const table = root ? root.querySelector(".table") : null;
    const sheet = root ? root.querySelector(".decision-sheet") : null;
    if (!table) return;
    if (sheet && getComputedStyle(sheet).display !== "none") {
      table.style.setProperty(
        "--decision-sheet-h",
        `${Math.ceil(sheet.getBoundingClientRect().height)}px`,
      );
    } else {
      table.style.removeProperty("--decision-sheet-h");
    }
  }

  function render() {
    const state = STATES[currentStateKey];
    document.querySelector("#match-root").innerHTML = renderGame(state);
    syncDecisionRoom();
    syncSettingsUi();
  }

  function setState(nextKey, options) {
    if (!STATES[nextKey]) return;
    currentStateKey = nextKey;
    render();
    if (!options || options.cue !== false) fireStateCue(STATES[nextKey]);
    const url = new URL(window.location.href);
    url.searchParams.set("state", nextKey);
    window.history.replaceState(null, "", url.toString());
    document.querySelectorAll(".demo-state").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.state === nextKey ? "true" : "false");
    });
  }

  // ---------- static dialogs + demo chrome ----------
  function buildDialogs() {
    const cueRows = CUE_META.map(
      (cue) => `<li class="cue-row">
        <span class="cue-copy"><span class="cue-name">${cue.label}</span><span class="cue-desc">${cue.desc}</span></span>
        <button type="button" class="test-cue-btn" data-test-cue="${cue.id}" aria-label="Test ${cue.label}">Test</button>
      </li>`,
    ).join("");
    const soundDialog = `<dialog class="sound-dialog" id="sound-dialog" aria-labelledby="sound-title">
      <div class="dialog-head">
        <h2 class="dialog-title" id="sound-title">Sound cues</h2>
        <button type="button" class="dialog-close" data-close-dialog="sound-dialog">Close</button>
      </div>
      <div class="dialog-scroll">
        <p class="dialog-note">Focus cues, separate from background music. They play after your first tap or key press.</p>
        <div class="cue-controls">
          <button type="button" role="switch" aria-checked="${prefs.enabled ? "true" : "false"}" class="switch-btn" data-testid="cue-toggle"><span>Sound cues</span><span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span></button>
          <label class="volume-label">Volume <input type="range" min="0" max="100" step="1" value="${Math.round(prefs.volume * 100)}" aria-label="Sound cue volume" data-testid="cue-volume"><output class="volume-output" data-testid="cue-volume-output">${Math.round(prefs.volume * 100)}%</output></label>
          <button type="button" role="switch" aria-checked="${prefs.haptics ? "true" : "false"}" class="switch-btn" data-testid="cue-haptics"${option === "a" ? " hidden" : ""}><span>Haptics</span><span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span></button>
        </div>
        <p class="audio-status" data-testid="audio-status">Audio locked — tap or press any key to unlock cues.</p>
        <p class="last-cue">Last cue: <strong data-testid="cue-last">${lastCueText}</strong></p>
        <ul class="cue-list">${cueRows}</ul>
      </div>
    </dialog>`;

    const optionLinks = ["a", "b", "c"]
      .map(
        (value) =>
          `<a class="demo-link" href="option-${value}.html?state=${currentStateKey}${capture ? "&capture=1" : ""}"${value === option ? ' aria-current="page"' : ""}>${OPTION_LABELS[value]}</a>`,
      )
      .join("");
    const stateButtons = STATE_ORDER.map(
      (key) =>
        `<button type="button" class="demo-state" data-state="${key}" aria-pressed="${key === currentStateKey ? "true" : "false"}">${DEMO_LABELS[key]}</button>`,
    ).join("");
    const demo = `<button type="button" class="demo-fab" data-demo-open="true">Proposal demo</button>
    <dialog class="demo-dialog" id="demo-dialog" aria-labelledby="demo-title">
      <div class="dialog-head">
        <h2 class="dialog-title" id="demo-title">Proposal demo</h2>
        <button type="button" class="dialog-close" data-close-dialog="demo-dialog">Close</button>
      </div>
      <div class="demo-body">
        <p class="dialog-note">Review controls only — not part of the proposed UI. Screenshots use ?capture=1 to hide this button.</p>
        <div class="demo-row">${optionLinks}</div>
        <div class="demo-row">${stateButtons}</div>
        <div class="demo-row">
          <button type="button" class="demo-link" data-theme-toggle="true">Toggle light / dark</button>
        </div>
      </div>
    </dialog>`;
    document.querySelector("#dialogs").innerHTML = soundDialog + (capture ? "" : demo);
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null) return;

      if (target.closest('[data-cue-open="true"]')) {
        const dialog = document.querySelector("#sound-dialog");
        const btn = document.querySelector('[data-testid="cue-settings-toggle"]');
        if (dialog) {
          dialog.showModal();
          if (btn) btn.setAttribute("aria-expanded", "true");
          syncSettingsUi();
        }
        return;
      }

      if (target.closest('[data-demo-open="true"]')) {
        const dialog = document.querySelector("#demo-dialog");
        if (dialog) dialog.showModal();
        return;
      }

      const close = target.closest("[data-close-dialog]");
      if (close) {
        const dialog = document.querySelector(`#${close.dataset.closeDialog}`);
        if (dialog) dialog.close();
        return;
      }

      if (target.closest('[data-testid="cue-toggle"]')) {
        prefs.enabled = !prefs.enabled;
        writePref(KEYS.enabled, prefs.enabled);
        syncSettingsUi();
        return;
      }

      if (target.closest('[data-testid="cue-haptics"]')) {
        prefs.haptics = !prefs.haptics;
        writePref(KEYS.haptics, prefs.haptics);
        if (prefs.haptics && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate(HAPTIC_PATTERNS["your-priority"]);
          } catch {
            // Ignore refused vibration.
          }
        }
        syncSettingsUi();
        return;
      }

      const testCue = target.closest("[data-test-cue]");
      if (testCue) {
        playCue(testCue.dataset.testCue, { force: true });
        return;
      }

      const demoState = target.closest(".demo-state");
      if (demoState) {
        const dialog = document.querySelector("#demo-dialog");
        if (dialog) dialog.close();
        setState(demoState.dataset.state);
        return;
      }

      const themeToggle = target.closest("[data-theme-toggle]");
      if (themeToggle) {
        const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
        document.documentElement.dataset.theme = next;
        const url = new URL(window.location.href);
        url.searchParams.set("theme", next);
        window.history.replaceState(null, "", url.toString());
        return;
      }

      const action = target.closest("[data-action]");
      if (action) {
        const state = STATES[currentStateKey];
        if (action.dataset.action === "confirm" && state.decision) {
          setState("turn", { cue: true });
        } else if (action.dataset.action === "rematch") {
          playCue("rematch");
        } else {
          fireStateCue(state);
        }
      }
    });

    document.addEventListener("input", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.dataset.testid === "cue-volume") {
        prefs.volume = Math.min(1, Math.max(0, Number(target.value) / 100));
        writePref(KEYS.volume, prefs.volume);
        syncSettingsUi();
      }
    });

    document.addEventListener(
      "close",
      (event) => {
        const dialog = event.target;
        if (dialog instanceof HTMLDialogElement && dialog.id === "sound-dialog") {
          const btn = document.querySelector('[data-testid="cue-settings-toggle"]');
          if (btn) btn.setAttribute("aria-expanded", "false");
        }
      },
      true,
    );
  }

  buildDialogs();
  document.querySelector("#match-root").innerHTML = renderGame(STATES[currentStateKey]);
  syncDecisionRoom();
  bindEvents();
  syncSettingsUi();
  window.addEventListener("resize", syncDecisionRoom);
})();
