/* Proposal mockups for issue #989 — centered response modal.
   Shared review board + state + per-option response surface.
   Design only: nothing here ships in production. */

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
    defy: { name: "Defy", src: ART + "large__front__ogn__045__defy.webp" },
    daring: { name: "Daring Poro", src: ART + "large__front__ogn__210__daring-poro.webp" },
    mystic: { name: "Mystic Poro", src: ART + "large__front__ogn__171__mystic-poro.webp" },
    voidGate: { name: "Void Gate", src: ART + "large__front__ogn__296__void-gate.webp" },
    baronPit: { name: "Baron Pit", src: ART + "large__front__unl__t01__baron-pit.webp" },
  };
  const RUNE_SRC = ART + "large__front__sfd__r01b__fury-rune.webp";

  const ICONS = {
    back: '<path d="m15 18-6-6 6-6"/>',
    alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    hourglass:
      '<path d="M6 3h12"/><path d="M6 21h12"/><path d="M7 3v4l5 5-5 5v4"/><path d="M17 3v4l-5 5 5 5v4"/>',
    sparkles:
      '<path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z"/><path d="m19 15 .8 1.8L21.5 18l-1.7.7L19 21l-.8-2.3-1.7-.7 1.7-1.2L19 15Z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    shield: '<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z"/>',
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  };

  function icon(name, size) {
    const s = size || 16;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  const RESPONSES = {
    defy: {
      id: "defy",
      card: CARD.defy,
      timing: "Reaction",
      summary: "Counter Gust (costs 4 or less).",
      cost: "1 Energy + 1 Power",
      shortCost: "Payable",
    },
    flash: {
      id: "flash",
      card: CARD.flash,
      timing: "Reaction",
      summary: "Move up to 2 friendly units to Base.",
      cost: "2 Energy",
      shortCost: "Payable",
    },
  };

  const HAND_DEFAULT = [
    { card: CARD.defy, response: true },
    { card: CARD.flash, response: true },
    { card: CARD.tibbers, dim: true },
    { card: CARD.pouty, dim: true },
    { card: CARD.merchant, dim: true },
  ];

  const HAND_NO_RESPONSE = [
    { card: CARD.defy, dim: true },
    { card: CARD.tibbers, dim: true },
    { card: CARD.pouty, dim: true },
    { card: CARD.merchant, dim: true },
  ];

  const BASE_STATE = {
    youActive: false,
    oppActive: false,
    youTask: "Waiting",
    oppTask: "Waiting",
    turnNumber: "Turn 3",
    headerStatus: "Turn 3 · Your Priority · Chain 1",
    spotlightTitle: "Your Priority",
    spotlightSub: "Turn 3 · Chain 1",
    panelTurnDetail: "Chain · Priority: You",
    panelTitle: "Your Priority",
    panelDetail: "You have Priority on the Chain.",
    panelHint: "Respond, or Resolve the top item.",
    action: null,
    phaseLabel: "Chain 1 · Your Priority",
    selected: "defy",
    responses: ["defy", "flash"],
    modal: "response",
    timer: "0:18",
    chainNote: null,
    hand: HAND_DEFAULT,
    log: [
      { turn: "Turn 3 · You", text: "You played Traveling Merchant to Base." },
      { turn: "Turn 3 · Bia", text: "Bia played Gust." },
    ],
  };

  const chainGust = {
    name: "Gust",
    card: CARD.gust,
    controller: "Bia",
    state: "Closed · Neutral",
    priority: "You",
    passes: "Bia passed",
    meta: "Chaos · Spell · 1 Energy",
    rules: ["[Reaction] Return a unit at a battlefield with 3 Might or less to its owner's hand."],
  };

  const chainGustOwn = {
    ...chainGust,
    controller: "You",
    priority: "Bia",
    passes: "Waiting for Bia",
    state: "Closed · Neutral",
  };

  const chainFirestorm = {
    name: "Firestorm",
    card: CARD.firestorm,
    controller: "Bia",
    state: "Closed · Neutral",
    priority: "You",
    passes: "Bia passed",
    meta: "Fury · Spell · 6 Energy + 1 Power",
    rules: ["Deal 3 to all enemy units at a battlefield."],
  };

  const chainDefy = {
    name: "Defy",
    card: CARD.defy,
    controller: "You",
    state: "Closed · Neutral",
    priority: "Bia",
    passes: "Waiting for Bia",
    meta: "Calm · Spell · 1 Energy + 1 Power",
    rules: ["[Reaction] Counter a spell that costs no more than 4 and no more than 1 Power."],
  };

  const STATES = {
    response: {
      ...BASE_STATE,
      key: "response",
      chain: chainGust,
      youActive: true,
      youTask: "Your Priority",
      modal: "response",
      timer: "0:18",
      log: [
        { turn: "Turn 3 · You", text: "You played Traveling Merchant to Base." },
        { turn: "Turn 3 · Bia", text: "Bia played Gust and passed Priority." },
      ],
    },
    "response-notimer": {
      ...BASE_STATE,
      key: "response-notimer",
      chain: chainGust,
      youActive: true,
      youTask: "Your Priority",
      modal: "response",
      timer: null,
      log: [
        { turn: "Turn 3 · You", text: "You played Traveling Merchant to Base." },
        { turn: "Turn 3 · Bia", text: "Bia played Gust and passed Priority." },
        { turn: "Turn 3", text: "This table plays without a timer." },
      ],
    },
    minimized: {
      ...BASE_STATE,
      key: "minimized",
      chain: chainGust,
      youActive: true,
      youTask: "Your Priority",
      modal: "minimized",
      timer: "0:18",
    },
    reconnect: {
      ...BASE_STATE,
      key: "reconnect",
      chain: chainGust,
      youActive: false,
      youTask: "Your Priority",
      modal: "reconnect",
      timer: "Paused",
      log: [
        { turn: "Turn 3 · You", text: "You played Traveling Merchant to Base." },
        { turn: "Turn 3 · Bia", text: "Bia played Gust and passed Priority." },
        { turn: "Turn 3", text: "Connection lost. Reconnecting." },
      ],
    },
    "pass-confirm": {
      ...BASE_STATE,
      key: "pass-confirm",
      chain: chainGust,
      youActive: true,
      youTask: "Your Priority",
      modal: "pass-confirm",
      timer: "0:18",
    },
    "no-response": {
      ...BASE_STATE,
      key: "no-response",
      chain: chainFirestorm,
      chainNote: "No legal response.",
      hand: HAND_NO_RESPONSE,
      responses: [],
      modal: null,
      timer: null,
      youActive: true,
      youTask: "Your Priority",
      headerStatus: "Turn 3 · Your Priority · Chain 1",
      spotlightTitle: "Your Priority",
      spotlightSub: "Turn 3 · Chain 1",
      panelTitle: "Your Priority",
      panelDetail: "Bia played Firestorm.",
      panelHint: "No legal response. Resolve to let Firestorm resolve.",
      action: { kind: "passPriority", label: "Resolve", icon: "check" },
      log: [
        { turn: "Turn 3 · You", text: "You moved Traveling Merchant to Void Gate." },
        { turn: "Turn 3 · Bia", text: "Bia played Firestorm and passed Priority." },
      ],
    },
    "own-action": {
      ...BASE_STATE,
      key: "own-action",
      chain: chainGustOwn,
      hand: HAND_DEFAULT,
      responses: [],
      modal: null,
      timer: null,
      youActive: false,
      oppActive: false,
      youTask: "Waiting",
      oppTask: "Responding",
      headerStatus: "Turn 3 · Waiting for Bia · Chain 1",
      spotlightTitle: "Waiting for Bia",
      spotlightSub: "Turn 3 · Chain 1",
      panelTurnDetail: "Chain · Priority: Bia",
      panelTitle: "Waiting for Bia",
      panelDetail: "You played Gust. Bia has Priority.",
      panelHint: "Bia can respond or Pass.",
      action: null,
      phaseLabel: "Chain 1 · Waiting for Bia",
      log: [
        { turn: "Turn 3 · You", text: "You played Gust." },
        { turn: "Turn 3 · Bia", text: "Bia has Priority on the Chain." },
      ],
    },
    responded: {
      ...BASE_STATE,
      key: "responded",
      chain: chainDefy,
      hand: HAND_DEFAULT.filter((entry) => entry.card !== CARD.defy),
      responses: [],
      modal: null,
      timer: null,
      youActive: false,
      oppActive: false,
      youTask: "Waiting",
      oppTask: "Responding",
      headerStatus: "Turn 3 · Waiting for Bia · Chain 2",
      spotlightTitle: "Waiting for Bia",
      spotlightSub: "Turn 3 · Chain 2",
      panelTurnDetail: "Chain · Priority: Bia",
      panelTitle: "Waiting for Bia",
      panelDetail: "You played Defy on Gust.",
      panelHint: "Bia can respond or Pass.",
      action: null,
      phaseLabel: "Chain 2 · Waiting for Bia",
      log: [
        { turn: "Turn 3 · Bia", text: "Bia played Gust." },
        { turn: "Turn 3 · You", text: "You played Defy on Gust." },
      ],
    },
    passed: {
      ...BASE_STATE,
      key: "passed",
      chain: null,
      hand: HAND_DEFAULT,
      responses: [],
      modal: null,
      timer: null,
      youActive: false,
      oppActive: false,
      youTask: "Waiting",
      oppTask: "Taking the turn",
      headerStatus: "Turn 3 · Waiting for Bia",
      spotlightTitle: "Waiting for Bia",
      spotlightSub: "Turn 3 · Your pass resolved Gust",
      panelTurnDetail: "Waiting for Bia",
      panelTitle: "Waiting for Bia",
      panelDetail: "You passed Priority. Gust resolved.",
      panelHint: "The table updates when Bia acts.",
      action: null,
      phaseLabel: "Waiting for Bia",
      log: [
        { turn: "Turn 3 · Bia", text: "Bia played Gust." },
        { turn: "Turn 3 · You", text: "You passed Priority. Gust resolved." },
      ],
    },
  };

  const STATE_ORDER = [
    "response",
    "response-notimer",
    "minimized",
    "reconnect",
    "pass-confirm",
    "no-response",
    "own-action",
    "responded",
    "passed",
  ];
  const DEMO_LABELS = {
    response: "Response (timer)",
    "response-notimer": "Response (no timer)",
    minimized: "Minimized",
    reconnect: "Reconnecting",
    "pass-confirm": "Pass confirm (B)",
    "no-response": "No legal response",
    "own-action": "Your action / waiting",
    responded: "Responded with Defy",
    passed: "Passed / resolved",
  };
  const OPTION_LABELS = {
    a: "Option A · Respond dialog",
    b: "Option B · Resolve guard",
    c: "Option C · Card-first sheet",
  };

  const params = new URLSearchParams(window.location.search);
  const option = ["a", "b", "c"].includes(document.body.dataset.option)
    ? document.body.dataset.option
    : "a";
  const capture = params.get("capture") === "1";
  document.documentElement.dataset.capture = capture ? "1" : "0";
  const initialTheme = params.get("theme") === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = initialTheme;
  let currentStateKey = STATES[params.get("state")] ? params.get("state") : "response";
  let selectedResponseId = STATES[currentStateKey].selected || "defy";
  let focusAfterRender = null;

  // ---------- small render helpers ----------
  function gameCard(card) {
    return `<div class="card" title="${card.name}"><div class="card-art"><img src="${card.src}" alt="" loading="eager"></div><span class="card-cap">${card.name}</span></div>`;
  }

  function handCard(entry) {
    const card = entry.card;
    const attrs = [entry.response ? 'data-response="true"' : "", entry.dim ? 'data-dim="true"' : ""]
      .filter(Boolean)
      .join(" ");
    return `<div class="hand-card" role="listitem" aria-label="${card.name}" ${attrs}><div class="card-art"><img src="${card.src}" alt="" loading="eager"></div><span class="hand-cap">${card.name}</span></div>`;
  }

  function runeMarkup() {
    return `<span class="card" title="Fury Rune"><div class="card-art"><img src="${RUNE_SRC}" alt="" loading="eager"></div><span class="card-cap">Fury Rune</span></span>`;
  }

  function battlefieldUnit(card, owner) {
    return `<span class="bf-unit" title="${card.name} · ${owner}"><img src="${card.src}" alt="${card.name}" loading="eager"></span>`;
  }

  function battlefieldMarkup(state) {
    const contested =
      state.key === "response" ||
      state.key === "response-notimer" ||
      state.key === "minimized" ||
      state.key === "reconnect" ||
      state.key === "pass-confirm" ||
      state.key === "no-response" ||
      state.key === "own-action" ||
      state.key === "responded";
    const focusState = contested ? "Contested · Focus: You" : "Uncontrolled";
    return `<div class="battlefields" data-area="battlefields">
      <div class="bf" data-contested="${contested ? "true" : "false"}" data-battlefield-id="void-gate">
        <div class="bf-head"><h2 class="bf-name">Void Gate</h2><span class="bf-state">${focusState}</span></div>
        <div class="bf-body">
          <div class="bf-card"><img src="${CARD.voidGate.src}" alt="Void Gate" loading="eager"></div>
          <div class="bf-units">${battlefieldUnit(CARD.merchant, "You")}${battlefieldUnit(CARD.pouty, "Bia")}</div>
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

  function chainMarkup(state) {
    if (!state.chain) return "";
    const chain = state.chain;
    const count = state.key === "responded" ? 2 : 1;
    const isResponseWindow =
      state.key === "response" ||
      state.key === "response-notimer" ||
      state.key === "minimized" ||
      state.key === "reconnect" ||
      state.key === "pass-confirm";
    const actionMarkup = isResponseWindow
      ? `<button type="button" class="chain-respond" data-modal-open="true" data-testid="chain-respond">Respond…</button>`
      : "";
    return `<section class="panel-section chain-panel" aria-label="Chain" data-testid="chain-panel">
      <h2 class="panel-title">Chain <span aria-hidden="true">${count}</span></h2>
      <div class="chain-card">
        <span class="chain-art"><img src="${chain.card.src}" alt="" loading="eager"></span>
        <div class="chain-info">
          <p class="chain-name">${chain.name}</p>
          <p class="chain-line">Controller: ${chain.controller}</p>
          <p class="chain-line" data-you="${chain.priority === "You" ? "true" : "false"}">Priority: ${chain.priority}</p>
          <p class="chain-line">${chain.passes}</p>
          <p class="chain-line">${chain.state}</p>
        </div>
      </div>
      ${state.chainNote ? `<p class="response-rule" data-muted="true">${state.chainNote}</p>` : ""}
      ${actionMarkup}
    </section>`;
  }

  function panelMarkup(state) {
    const iconName =
      state.key === "no-response"
        ? "alert"
        : state.key === "own-action" || state.key === "responded" || state.key === "passed"
          ? "hourglass"
          : state.key === "reconnect"
            ? "hourglass"
            : "layers";
    const focusBlock = `<section class="focus-hero" data-you="${state.youActive ? "true" : "false"}" aria-label="Focus" data-testid="focus-hero">
      <div class="focus-hero-head"><span class="focus-hero-icon">${icon(iconName, 16)}</span><span class="focus-hero-kicker">Focus</span></div>
      <h2 class="focus-hero-title">${state.panelTitle}</h2>
      <p class="focus-hero-detail">${state.panelDetail}</p>
      <p class="focus-hero-hint">${state.panelHint}</p>
    </section>`;
    const logMarkup = state.log
      .map((entry) => `<li><span class="log-turn">${entry.turn}</span> ${entry.text}</li>`)
      .join("");
    return `<aside class="panel" aria-label="Match panel" data-area="panel">
      <div class="panel-head">
        <h2 class="panel-turn">${state.turnNumber}</h2>
        <p class="panel-turn-detail">${state.panelTurnDetail}</p>
      </div>
      ${focusBlock}
      ${chainMarkup(state)}
      <section class="panel-section log-section" aria-label="Turn log" data-testid="log-section">
        <h2 class="panel-title">Turn log</h2>
        <ul class="log-list">${logMarkup}</ul>
      </section>
    </aside>`;
  }

  function actionMarkup(state) {
    if (!state.action) {
      return `<div class="action-col">
        <div class="action-dock" aria-hidden="true" data-testid="action-dock"></div>
        <p class="phase-label">${state.phaseLabel}</p>
      </div>`;
    }
    return `<div class="action-col">
      <button type="button" class="action-btn" data-kind="${state.action.kind}" data-action="${state.action.kind}" data-testid="primary-action">${icon(state.action.icon || "check", 14)}<span>${state.action.label}</span></button>
      <p class="phase-label">${state.phaseLabel}</p>
    </div>`;
  }

  function headerStatusMarkup(state) {
    return `<span class="spotlight-chip" data-you="${state.youActive ? "true" : "false"}" data-testid="spotlight-chip">
      <span class="spotlight-icon">${icon(state.youActive ? "layers" : "hourglass", 15)}</span>
      <span class="spotlight-copy"><span class="spotlight-title">${state.spotlightTitle}</span><span class="spotlight-sub">${state.spotlightSub}</span></span>
    </span>`;
  }

  function reopenBarMarkup(state) {
    if (state.modal !== "minimized") return "";
    const timerText = state.timer ? state.timer : "No timer";
    return `<div class="response-reopen-bar" data-testid="response-reopen-bar">
      <button type="button" class="response-pill" data-modal-open="true" data-testid="response-pill" aria-label="Respond to ${state.chain.name}. Time left ${timerText}. Open response dialog.">
        ${icon("alert", 15)}
        <span>Respond to ${state.chain.name}</span>
        <span class="response-pill-timer" aria-hidden="true">${timerText}</span>
      </button>
      <p class="response-pill-hint">Your Priority · Chain 1</p>
    </div>`;
  }

  function responseRowsMarkup(state, selected) {
    if (state.responses.length === 0) {
      return `<div class="response-no-response">No legal responses.</div>`;
    }
    if (option === "c") {
      const tiles = state.responses
        .map((id) => {
          const response = RESPONSES[id];
          const pressed = id === selected;
          return `<button type="button" class="response-tile" data-action="select-response" data-response-id="${id}" data-testid="response-option-${id}" aria-pressed="${pressed ? "true" : "false"}">
            <span class="response-tile-art"><img src="${response.card.src}" alt="" loading="eager"></span>
            <span class="response-tile-name">${response.card.name}</span>
            <span class="response-tile-cost">${response.shortCost}</span>
            ${pressed ? `<span class="response-tile-check" aria-hidden="true">${icon("check", 12)}</span>` : ""}
          </button>`;
        })
        .join("");
      return `<div class="response-tiles" role="group" aria-label="Legal responses">${tiles}</div>`;
    }
    const rows = state.responses
      .map((id) => {
        const response = RESPONSES[id];
        const pressed = id === selected;
        return `<button type="button" class="response-row" data-action="select-response" data-response-id="${id}" data-testid="response-option-${id}" aria-pressed="${pressed ? "true" : "false"}">
          <span class="response-row-art"><img src="${response.card.src}" alt="" loading="eager"></span>
          <span class="response-row-copy">
            <span class="response-row-name">${response.card.name}</span>
            <span class="response-row-sub">${response.timing} · ${response.summary}</span>
          </span>
          <span class="response-row-cost">${response.shortCost}</span>
          <span class="response-row-check" aria-hidden="true">${icon("check", 12)}</span>
        </button>`;
      })
      .join("");
    return `<div class="response-list" role="group" aria-label="Legal responses">${rows}</div>`;
  }

  function responseDialogMarkup(state) {
    const chain = state.chain;
    const selected = state.responses.includes(selectedResponseId)
      ? selectedResponseId
      : state.responses[0] || "defy";
    const selectedResponse = RESPONSES[selected];
    const reconnecting = state.modal === "reconnect";
    const confirm = state.modal === "pass-confirm";
    const timerMuted = state.timer === null || state.timer === "Paused";
    const timerLabel = state.timer === null ? "No timer" : state.timer;
    const timerAria =
      state.timer === null
        ? "No timer"
        : reconnecting
          ? "Timer paused"
          : `Time left ${state.timer}`;
    const headTools = `<div class="response-head-tools">
      <span class="response-timer" data-muted="${timerMuted ? "true" : "false"}" role="timer" aria-label="${timerAria}" data-testid="response-timer">${timerMuted ? "" : icon("clock", 12)}${timerLabel}</span>
      <button type="button" class="response-minimize" data-action="minimize" data-testid="response-minimize" aria-label="View the board without passing">${icon("eye", 14)}<span>View board</span></button>
    </div>`;
    const head = `<div class="response-head">
      <div class="response-head-copy">
        <p class="response-kicker">Respond to Bia's spell</p>
        <h2 class="response-head-title" id="response-title">${chain.name}</h2>
        <p class="response-head-sub">${chain.meta} · ${chain.controller} has the Chain</p>
      </div>
      ${headTools}
    </div>`;
    let choices;
    if (confirm) {
      choices = `<div class="response-choices">
        <p class="response-rule" data-muted="true">${chain.rules[0]}</p>
        <div class="response-guard">
          <h3 class="response-guard-title">Let ${chain.name} resolve?</h3>
          <p class="response-guard-text" id="response-desc">No response will be played. ${chain.name} resolves and your Defy stays in your hand.</p>
        </div>
      </div>`;
    } else {
      choices = `<div class="response-choices">
        ${reconnecting ? `<p class="response-reconnect" role="status">${icon("hourglass", 13)}<span>Reconnecting… Actions are paused until the table reconnects.</span></p>` : ""}
        <p class="response-rule" id="response-desc">${chain.rules[0]}</p>
        <p class="response-section-label">You can respond with</p>
        ${responseRowsMarkup(state, selected)}
      </div>`;
    }
    const footer = confirm
      ? `<div class="response-footer">
          <button type="button" class="response-primary" data-action="keep-responding" data-testid="response-keep" ${reconnecting ? "disabled" : ""}>${icon("shield", 14)}<span>Keep responding</span></button>
          <button type="button" class="response-pass" data-action="pass-anyway" data-testid="response-pass-anyway" ${reconnecting ? "disabled" : ""}>Pass — let ${chain.name} resolve</button>
        </div>`
      : `<div class="response-footer">
          <button type="button" class="response-primary" data-action="respond" data-testid="response-primary" ${reconnecting ? "disabled" : ""}>
            ${icon("bolt", 14)}<span>Respond with ${selectedResponse.card.name}</span>
          </button>
          <span class="response-pass-wrap">
            <button type="button" class="response-pass" data-action="pass" data-testid="response-pass" ${reconnecting ? "disabled" : ""}>${option === "b" ? "Pass…" : `Pass — let ${chain.name} resolve`}</button>
          </span>
          <span class="response-pass-hint">${option === "b" ? `${chain.name} resolves only after you confirm.` : `${chain.name} resolves without a response.`}</span>
        </div>`;
    return `<div class="response-layer" data-testid="response-layer">
      <section class="response-dialog" role="dialog" aria-modal="true" aria-labelledby="response-title" aria-describedby="response-desc" data-testid="response-dialog" data-variant="${option}" data-state="${state.modal}">
        ${head}
        <div class="response-body">
          <div class="response-action-col">
            <div class="response-card-art"><img src="${chain.card.src}" alt="${chain.name}" loading="eager"></div>
            <p class="response-card-meta">${chain.meta}</p>
          </div>
          ${choices}
        </div>
        ${footer}
      </section>
    </div>`;
  }

  function renderGame(state) {
    const hand = state.hand.map(handCard).join("");
    return `<main class="table" data-testid="match-table" data-state="${state.key}" data-option="${option}">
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
      </header>
      ${reopenBarMarkup(state)}
      <div class="body">
        <div class="field" data-area="field">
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
                <span class="plate-clock">${state.timer && state.timer !== "No timer" && state.timer !== "Paused" ? state.timer : "1:58"}</span>
              </div>
              <div class="zone base" aria-label="Your Base">
                <span class="zone-label">Base</span>
                <div class="card-row">${gameCard(CARD.merchant)}</div>
              </div>
              <div class="zone runes"><span class="zone-label">Runes</span><div class="card-row">${runeMarkup()}${runeMarkup()}</div></div>
              <div class="zone identity"><span class="zone-label">Legend</span><div class="card-row">${gameCard(CARD.annie)}</div></div>
              ${actionMarkup(state)}
            </div>
            <div class="hand" data-area="hand" role="list" aria-label="Cards in your hand">${hand}</div>
          </div>
        </div>
        ${panelMarkup(state)}
      </div>
      <nav class="rail-nav" aria-label="Board rail" data-testid="board-rail">
        <button type="button" class="rail-btn">Log</button>
        <button type="button" class="rail-btn">Leave</button>
      </nav>
    </main>`;
  }

  function buildDialogs() {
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
    const demo = `<button type="button" class="demo-fab" data-demo-open="true" aria-haspopup="dialog">Proposal demo</button>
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
    return demo;
  }

  function syncFocus() {
    const state = STATES[currentStateKey];
    const dialog = document.querySelector('[data-testid="response-dialog"]');
    if (dialog && focusAfterRender) {
      const target = focusAfterRender;
      focusAfterRender = null;
      const el = dialog.querySelector(target);
      if (el instanceof HTMLElement) el.focus({ preventScroll: true });
      return;
    }
    if (!dialog) {
      const target = focusAfterRender;
      focusAfterRender = null;
      if (target) {
        const el = document.querySelector(target);
        if (el instanceof HTMLElement) el.focus({ preventScroll: true });
      }
      return;
    }
    focusAfterRender = null;
    const selected = dialog.querySelector(
      state.modal === "pass-confirm"
        ? '[data-testid="response-keep"]'
        : `[data-testid="response-option-${selectedResponseId}"]`,
    );
    if (selected instanceof HTMLElement) selected.focus({ preventScroll: true });
  }

  function render() {
    const state = STATES[currentStateKey];
    const modal = state.modal;
    const matchRoot = document.querySelector("#match-root");
    const responseRoot = document.querySelector("#response-root");
    matchRoot.innerHTML = renderGame(state);
    const dialogMarkup =
      modal === "response" || modal === "reconnect" || modal === "pass-confirm"
        ? responseDialogMarkup(state)
        : "";
    responseRoot.innerHTML = dialogMarkup;
    const hasDialog = dialogMarkup !== "";
    if (hasDialog) {
      matchRoot.setAttribute("aria-hidden", "true");
      matchRoot.inert = true;
    } else {
      matchRoot.removeAttribute("aria-hidden");
      matchRoot.inert = false;
    }
    syncFocus();
  }

  function setState(nextKey, opts) {
    if (!STATES[nextKey]) return;
    currentStateKey = nextKey;
    const next = STATES[nextKey];
    selectedResponseId = next.selected || "defy";
    render();
    if (opts && opts.focus) focusAfterRender = opts.focus;
    if (opts && opts.focus) syncFocus();
    const url = new URL(window.location.href);
    url.searchParams.set("state", nextKey);
    window.history.replaceState(null, "", url.toString());
    document.querySelectorAll(".demo-state").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.state === nextKey ? "true" : "false");
    });
  }

  function closeDemoIfOpen() {
    const dialog = document.querySelector("#demo-dialog");
    if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
  }

  function focusableInDialog(dialog) {
    return Array.from(
      dialog.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el instanceof HTMLElement && el.getBoundingClientRect().width > 0);
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null) return;

      if (target.closest('[data-demo-open="true"]')) {
        const dialog = document.querySelector("#demo-dialog");
        if (dialog instanceof HTMLDialogElement) dialog.showModal();
        return;
      }
      const close = target.closest("[data-close-dialog]");
      if (close) {
        const dialog = document.querySelector(`#${close.dataset.closeDialog}`);
        if (dialog instanceof HTMLDialogElement) dialog.close();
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
      const demoState = target.closest(".demo-state");
      if (demoState) {
        closeDemoIfOpen();
        setState(demoState.dataset.state);
        return;
      }

      const minimize = target.closest('[data-action="minimize"]');
      if (minimize) {
        setState("minimized", { focus: '[data-testid="response-pill"]' });
        return;
      }
      const reopen = target.closest('[data-modal-open="true"]');
      if (reopen) {
        setState("response", {
          focus: '[data-testid="response-option-defy"]',
        });
        return;
      }
      const select = target.closest('[data-action="select-response"]');
      if (select) {
        selectedResponseId = select.dataset.responseId || "defy";
        render();
        focusAfterRender = `[data-testid="response-option-${selectedResponseId}"]`;
        syncFocus();
        return;
      }
      const respond = target.closest('[data-action="respond"]');
      if (respond) {
        setState("responded");
        return;
      }
      const pass = target.closest('[data-action="pass"]');
      if (pass) {
        if (option === "b") {
          setState("pass-confirm", { focus: '[data-testid="response-keep"]' });
        } else {
          setState("passed");
        }
        return;
      }
      const keep = target.closest('[data-action="keep-responding"]');
      if (keep) {
        setState("response", { focus: '[data-testid="response-option-defy"]' });
        return;
      }
      const passAnyway = target.closest('[data-action="pass-anyway"]');
      if (passAnyway) {
        setState("passed");
        return;
      }
      const action = target.closest("[data-action]");
      if (
        action &&
        (action.dataset.action === "passPriority" || action.dataset.action === "endTurn")
      ) {
        setState("passed");
      }
    });

    document.addEventListener("keydown", (event) => {
      const nativeDialog = document.querySelector("dialog[open]");
      if (nativeDialog) return;
      const dialog = document.querySelector('[data-testid="response-dialog"]');
      if (!dialog) return;
      if (event.key === "Escape") {
        event.preventDefault();
        const state = STATES[currentStateKey];
        if (state.modal === "pass-confirm") {
          setState("response", { focus: '[data-testid="response-pass"]' });
        } else {
          setState("minimized", { focus: '[data-testid="response-pill"]' });
        }
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = focusableInDialog(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  document.querySelector("#dialogs").innerHTML = capture ? "" : buildDialogs();
  render();
  bindEvents();
})();
