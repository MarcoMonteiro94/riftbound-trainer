/* Proposal mockups for issue #1015 — premium cosmetics craft study.
   Shared state machine, three UX directions, review controls, match boards.
   Design only: nothing here ships in production.
   Text the player sees is English, with the game's official vocabulary. */

(function () {
  "use strict";

  const ART = "../../../../scripts/play/art/";
  const ASSETS = "../assets/";

  const C = {
    annie: "large__front__ogs__017__annie-dark-child-starter.webp",
    annieFiery: "large__front__ogs__001__annie-fiery.webp",
    viBase: "large__front__ogn__036__vi-destructive.webp",
    viAlt: "large__front__pr__036a__vi-destructive.webp",
    merchant: "large__front__ogn__185__traveling-merchant.webp",
    pouty: "large__front__ogn__013__pouty-poro.webp",
    mystic: "large__front__ogn__171__mystic-poro.webp",
    tibbers: "large__front__ogs__018__tibbers.webp",
    gust: "large__front__ogn__169__gust.webp",
    flash: "large__front__ogs__011__flash.webp",
    rearguard: "large__front__ogn__010__legion-rearguard.webp",
    disintegrate: "large__front__ogn__005__disintegrate.webp",
    firestorm: "large__front__ogs__002__firestorm.webp",
    furyRune: "large__front__ogn__007__fury-rune.webp",
    chaosRune: "large__front__ogn__166__chaos-rune.webp",
    voidGate: "large__front__ogn__296__void-gate.webp",
    hillock: "large__front__ogn__297__windswept-hillock.webp",
    grove: "large__front__ogn__280__grove-of-the-god-willow.webp",
  };
  const art = (key) => ART + C[key];

  const PLAYMAT_COPY = [
    [
      "archive-gold",
      "Archive Gold",
      null,
      "Gold archive lines over a deep petrol field. The default playmat.",
    ],
    ["fury", "Fury Ember", "fury", "Ember-red chevrons over a deep petrol field."],
    ["calm", "Calm Tide", "calm", "Teal rings and slow arcs over a deep petrol field."],
    [
      "mind",
      "Mind Lattice",
      "mind",
      "Blue hex nodes and fine grid lines over a deep petrol field.",
    ],
    ["body", "Body Grove", "body", "Green branching veins over a deep petrol field."],
    ["chaos", "Chaos Prism", "chaos", "Violet facets and offset shards over a deep petrol field."],
    [
      "order",
      "Order Ledger",
      "order",
      "Gold ruling, compass arcs and ledger marks over a deep petrol field.",
    ],
  ];
  const PLAYMATS = PLAYMAT_COPY.map(([id, shortName, domain, description]) => ({
    id: `playmat-${id}`,
    name: `${shortName} Playmat`,
    shortName,
    domain,
    description,
    default: id === "archive-gold",
    file: `playmats/playmat-${id}.svg`,
    lightFile: `playmats/playmat-${id}-light.svg`,
  }));

  const BACK_COPY = [
    [
      "archive-gold",
      "Archive Gold",
      null,
      "Gold archive diamond on a dark petrol back. The default card back.",
    ],
    ["fury", "Fury Ember", "fury", "Ember-red chevrons, texture only."],
    ["calm", "Calm Tide", "calm", "Teal rings and waves, texture only."],
    ["mind", "Mind Lattice", "mind", "Blue hex lattice and nodes, texture only."],
    ["body", "Body Grove", "body", "Green branching veins, texture only."],
    ["chaos", "Chaos Prism", "chaos", "Violet facets and offset shards, texture only."],
    ["order", "Order Ledger", "order", "Gold ledger ruling and compass mark, texture only."],
  ];
  const CARDBACKS = BACK_COPY.map(([id, shortName, domain, description]) => ({
    id: `cardback-${id}`,
    name: `${shortName} Card Back`,
    shortName,
    domain,
    description,
    default: id === "archive-gold",
    file: `cardbacks/cardback-${id}.svg`,
  }));

  const single = (id, label, meta, img) => ({ id, label, meta, img });
  const DECK_MAIN = [
    {
      key: "vi",
      name: "Vi - Destructive",
      count: 3,
      type: "Unit · Fury · 2 Energy · 3 Might",
      base: art("viBase"),
      prints: [
        single("ogn-036", "Default printing", "OGN 036 · Rare", art("viBase")),
        single("pr-036a", "Alternate art", "PR 036a · Promo", art("viAlt")),
      ],
    },
    {
      key: "merchant",
      name: "Traveling Merchant",
      count: 3,
      type: "Unit · Chaos · 2 Energy · 2 Might",
      base: art("merchant"),
      prints: [single("ogn-185", "Default printing", "OGN 185 · Common", art("merchant"))],
    },
    {
      key: "pouty",
      name: "Pouty Poro",
      count: 3,
      type: "Unit · Fury · 2 Energy · 2 Might",
      base: art("pouty"),
      prints: [single("ogn-013", "Default printing", "OGN 013 · Common", art("pouty"))],
    },
    {
      key: "annieFiery",
      name: "Annie - Fiery",
      count: 1,
      type: "Unit · Fury · 5 Energy · 4 Might",
      base: art("annieFiery"),
      prints: [single("ogs-001", "Default printing", "OGS 001 · Rare", art("annieFiery"))],
    },
    {
      key: "rearguard",
      name: "Legion Rearguard",
      count: 3,
      type: "Unit · Fury · 2 Energy · 2 Might",
      base: art("rearguard"),
      prints: [single("ogn-010", "Default printing", "OGN 010 · Common", art("rearguard"))],
    },
    {
      key: "gust",
      name: "Gust",
      count: 3,
      type: "Spell · Chaos · 1 Energy",
      base: art("gust"),
      prints: [single("ogn-169", "Default printing", "OGN 169 · Common", art("gust"))],
    },
    {
      key: "flash",
      name: "Flash",
      count: 3,
      type: "Spell · Chaos · 2 Energy",
      base: art("flash"),
      prints: [single("ogs-011", "Default printing", "OGS 011 · Common", art("flash"))],
    },
    {
      key: "disintegrate",
      name: "Disintegrate",
      count: 3,
      type: "Spell · Fury · 4 Energy",
      base: art("disintegrate"),
      prints: [single("ogn-005", "Default printing", "OGN 005 · Uncommon", art("disintegrate"))],
    },
    {
      key: "firestorm",
      name: "Firestorm",
      count: 3,
      type: "Spell · Fury · 6 Energy",
      base: art("firestorm"),
      prints: [single("ogs-002", "Default printing", "OGS 002 · Rare", art("firestorm"))],
    },
    {
      key: "mystic",
      name: "Mystic Poro",
      count: 3,
      type: "Unit · Fury · 2 Energy · 2 Might",
      base: art("mystic"),
      prints: [single("ogn-171", "Default printing", "OGN 171 · Common", art("mystic"))],
    },
    {
      key: "tibbers",
      name: "Tibbers",
      count: 3,
      type: "Unit · Fury/Chaos · 8 Energy · 7 Might",
      base: art("tibbers"),
      prints: [single("ogs-018", "Default printing", "OGS 018 · Epic", art("tibbers"))],
    },
  ];
  const DECK = {
    name: "Spellstorm Control",
    legend: "Annie - Dark Child",
    main: DECK_MAIN,
    runes: [
      { name: "Fury Rune", count: 6, art: art("furyRune") },
      { name: "Chaos Rune", count: 6, art: art("chaosRune") },
    ],
    battlefields: [
      { name: "Void Gate", art: art("voidGate") },
      { name: "Windswept Hillock", art: art("hillock") },
      { name: "Grove of the God-Willow", art: art("grove") },
    ],
  };
  const BY_KEY = Object.fromEntries(DECK.main.map((row) => [row.key, row]));

  const findPlaymat = (id) => PLAYMATS.find((x) => x.id === id) || PLAYMATS[0];
  const findCardback = (id) => CARDBACKS.find((x) => x.id === id) || CARDBACKS[0];
  const playmatUrl = (id, t) =>
    ASSETS + (t === "light" ? findPlaymat(id).lightFile : findPlaymat(id).file);
  const cardbackUrl = (id) => ASSETS + findCardback(id).file;
  const printOf = (row, id) => row.prints.find((p) => p.id === id) || row.prints[0];
  const defaultPrint = (row) => row.prints[0].id;

  /* ---------------- states ---------------- */
  const DEF_PLAYMAT = "playmat-fury";
  const DEF_CARDBACK = "cardback-chaos";

  const STATE_DEFS = {
    "profile-guest": { label: "Guest · locked", account: "guest", view: "profile" },
    "profile-free": { label: "Free · locked", account: "free", view: "profile" },
    "profile-premium": { label: "Premium · overview", account: "premium", view: "profile" },
    playmats: {
      label: "Playmat picker",
      account: "premium",
      view: "playmats",
      draftPlaymat: "playmat-calm",
    },
    cardbacks: {
      label: "Card back picker",
      account: "premium",
      view: "cardbacks",
      draftCardback: "cardback-mind",
    },
    "deck-editor": { label: "Deck editor", account: "premium", view: "deck" },
    "altart-select": {
      label: "Alt art · select",
      account: "premium",
      view: "deck",
      artPanel: true,
      artCard: "vi",
      artDraft: "pr-036a",
    },
    "altart-no-alt": {
      label: "Alt art · none",
      account: "premium",
      view: "deck",
      artPanel: true,
      artCard: "merchant",
    },
    "altart-zoom": {
      label: "Alt art · zoom",
      account: "premium",
      view: "deck",
      artPanel: true,
      artCard: "vi",
      artDraft: "pr-036a",
      modal: "zoom",
    },
    "altart-reset": {
      label: "Alt art · reset",
      account: "premium",
      view: "deck",
      artPanel: true,
      artCard: "vi",
      artDraft: "pr-036a",
      modal: "altreset",
    },
    "reset-loadout": {
      label: "Reset cosmetics",
      account: "premium",
      view: "profile",
      modal: "loadoutreset",
    },
    saved: {
      label: "Saved feedback",
      account: "premium",
      view: "profile",
      savedPlaymat: "playmat-calm",
      savedCardback: "cardback-mind",
      savedNotice: "Cosmetics saved.",
    },
    "save-error": {
      label: "Save error",
      account: "premium",
      view: "playmats",
      draftPlaymat: "playmat-calm",
      saveError: "Couldn't save your selection. Check your connection and try again.",
    },
    "board-practice": {
      label: "Practice board",
      account: "premium",
      view: "board",
      boardMode: "practice",
    },
    "board-online": {
      label: "Online board",
      account: "premium",
      view: "board",
      boardMode: "online",
    },
    "board-spectator": {
      label: "Spectator board",
      account: "premium",
      view: "board",
      boardMode: "spectator",
    },
  };
  const STATE_ORDER = Object.keys(STATE_DEFS);
  const OPTIONS = ["a", "b", "c"];

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
    play: '<path d="m6 3 14 9-14 9V3Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    library:
      '<rect x="4" y="4" width="4" height="16" rx="1"/><rect x="10" y="4" width="4" height="16" rx="1"/><path d="m16.5 5.5 3 1-3 13-3-1 3-13Z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    image:
      '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
    sparkles:
      '<path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z"/><path d="m19 15 .7 1.6 1.6.7-1.6.7L19 21l-.7-1.6-1.6-.7 1.6-.7L19 15Z"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M11 8v6M8 11h6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M8 11h6"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.5-1.2 1-1.2 1.8"/><path d="M12 17h.01"/>',
    log: '<path d="M5 6h14M5 12h14M5 18h9"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6"/>',
    redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0-6 6"/>',
    settings:
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5h.1a1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1h.1a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>',
  };
  const icon = (name, size) =>
    `<svg viewBox="0 0 24 24" width="${size || 16}" height="${size || 16}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  const esc = (value) =>
    String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const stripTestIds = (html) => html.replace(/\sdata-testid="[^"]*"/g, "");

  /* ---------------- runtime state ---------------- */
  const params = new URLSearchParams(window.location.search);
  const option = document.body.dataset.option || "a";
  const capture = params.get("capture") === "1";
  let theme = params.get("theme") === "light" ? "light" : "dark";
  let stateName = STATE_DEFS[params.get("state")] ? params.get("state") : "profile-premium";
  let demoOpen = false;
  let state = null;

  function makeState(name) {
    const def = STATE_DEFS[name] || STATE_DEFS["profile-premium"];
    const next = {
      name,
      account: def.account || "premium",
      view: def.view || "profile",
      boardMode: def.boardMode || null,
      savedPlaymat: def.savedPlaymat || DEF_PLAYMAT,
      savedCardback: def.savedCardback || DEF_CARDBACK,
      draftPlaymat: def.draftPlaymat || def.savedPlaymat || DEF_PLAYMAT,
      draftCardback: def.draftCardback || def.savedCardback || DEF_CARDBACK,
      deckAltArt: { vi: "pr-036a" },
      artPanel: def.artPanel === true,
      artCard: def.artCard || "vi",
      artDraft: def.artDraft || "pr-036a",
      modal: def.modal || null,
      savedNotice: def.savedNotice || null,
      deckNotice: null,
      saveError: def.saveError || null,
      premiumInfo: false,
      zoom: 100,
    };
    if (!BY_KEY[next.artCard]) next.artCard = "vi";
    if (!BY_KEY[next.artCard].prints.some((p) => p.id === next.artDraft)) {
      next.artDraft = defaultPrint(BY_KEY[next.artCard]);
    }
    return next;
  }
  const applyState = (name) => {
    stateName = STATE_DEFS[name] ? name : "profile-premium";
    state = makeState(stateName);
  };
  const altArtCount = () =>
    Object.entries(state.deckAltArt).filter(([key, id]) => {
      const row = BY_KEY[key];
      return row && row.prints.length > 1 && id !== defaultPrint(row);
    }).length;

  /* ---------------- chrome ---------------- */
  const brandMark = () =>
    `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" focusable="false"><path d="M16 2 29 16 16 30 3 16z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M16 8.5 23 16l-7 7.5L9 16z" fill="currentColor"/><path d="M16 12.5 19 16l-3 3.5L13 16z" fill="var(--color-bg-deep)"/></svg></span>`;

  function renderSidebar(active) {
    const signedIn = state.account !== "guest";
    const nav = [
      ["home", "Home", "home"],
      ["play", "Play", "play"],
      ["cards", "Cards", "layers"],
      ["decks", "Decks", "library"],
    ]
      .map(
        ([key, label, glyph]) =>
          `<a href="#" class="side-link" data-action="noop"${key === active ? ' aria-current="page"' : ""}>${icon(glyph, 17)}<span>${label}</span></a>`,
      )
      .join("");
    const accountLine = signedIn
      ? state.account === "premium"
        ? "Premium · Cosmetics on"
        : "Signed in · Free"
      : "Not signed in";
    return `<aside class="sidebar" aria-label="Workspace">
      <a href="#" class="brand" data-action="noop" aria-label="Riftbound Trainer home">${brandMark()}<span class="brand-word"><b>RIFTBOUND</b><i>Trainer · Archive</i></span></a>
      <a href="#" class="btn btn-secondary side-cta" data-action="noop">${icon("layers", 15)} Build a deck</a>
      <nav class="side-nav" aria-label="Main">
        <p class="side-label">Workspace</p>${nav}
        <p class="side-label">Account</p>
        <a href="#" class="side-link" data-action="go-state" data-state="profile-premium"${active === "you" ? ' aria-current="page"' : ""}>${icon("sparkles", 17)}<span>Cosmetics</span></a>
      </nav>
      <div class="side-foot">
        <div class="side-user"><span class="avatar" aria-hidden="true">${icon("user", 16)}</span><span class="side-user-text"><b>${signedIn ? "Marco" : "Guest"}</b><span>${accountLine}</span></span></div>
        ${signedIn ? "" : '<button type="button" class="btn btn-secondary side-signin" data-action="noop" data-testid="side-signin">Sign in</button>'}
        <p class="side-note">Cosmetics are part of Premium. Practice and decks work without an account.</p>
      </div>
    </aside>`;
  }

  const renderTopbar = (crumbTail) =>
    `<header class="topbar" data-testid="site-header">
      <div class="top-brand brand">${brandMark()}<span class="brand-word"><b>RIFTBOUND</b><i>Trainer · Archive</i></span></div>
      <div class="crumb">${icon("home", 14)}<span>Workspace</span>${icon("chevronRight", 14)}<b>${esc(crumbTail)}</b></div>
      <a href="#" class="top-search" data-action="noop">${icon("search", 15)}<span>Search the library…</span></a>
    </header>`;

  function renderTabBar(active) {
    const tabs = [
      ["Home", "home", false, active === "home"],
      ["Cards", "layers", false, active === "cards"],
      ["Play", "play", true, active === "play"],
      ["Decks", "library", false, active === "decks"],
      ["You", "user", false, active === "you"],
    ]
      .map(([label, glyph, elevated, isActive]) => {
        const cls = `tab-link${elevated ? " tab-play" : ""}`;
        const leading = elevated
          ? `<span class="tab-play-icon">${icon(glyph, 20)}</span>`
          : icon(glyph, 20);
        return `<a href="#" class="${cls}" data-action="noop"${isActive ? ' aria-current="page"' : ""}>${leading}<span>${label}</span></a>`;
      })
      .join("");
    return `<nav class="tab-bar" aria-label="Primary" data-testid="mobile-tab-bar">${tabs}</nav>`;
  }

  function renderDemo() {
    const fab = `<button type="button" class="demo-fab" data-action="demo-toggle" data-testid="proposal-demo" aria-expanded="${demoOpen ? "true" : "false"}" aria-controls="demo-panel">${icon("menu", 15)} Proposal demo</button>`;
    if (!demoOpen) return fab;
    const states = STATE_ORDER.map(
      (key) =>
        `<button type="button" class="demo-btn" data-action="state" data-state="${key}" data-testid="demo-state-${key}" aria-current="${stateName === key ? "true" : "false"}">${esc(STATE_DEFS[key].label)}</button>`,
    ).join("");
    const options = OPTIONS.map((o) => {
      const query = `state=${stateName}${theme === "light" ? "&theme=light" : ""}${capture ? "&capture=1" : ""}`;
      return `<a class="demo-link" href="option-${o}.html?${query}" data-testid="demo-option-${o}"${option === o ? ' aria-current="page"' : ""}>Option ${o.toUpperCase()}</a>`;
    }).join("");
    return `${fab}
    <div class="demo-panel" id="demo-panel" role="dialog" aria-label="Proposal demo" data-testid="demo-panel">
      <div class="demo-head"><p class="demo-title">Proposal demo</p><button type="button" class="demo-btn" data-action="demo-close" data-testid="demo-close">Close</button></div>
      <div><p class="demo-group-label">State</p><div class="demo-grid">${states}</div></div>
      <div><p class="demo-group-label">Option</p><div class="demo-row">${options}</div></div>
      <div><p class="demo-group-label">Theme</p><div class="demo-row"><button type="button" class="demo-btn" data-action="theme" data-testid="demo-theme">Theme: ${theme === "dark" ? "Dark → Light" : "Light → Dark"}</button></div></div>
      <p class="demo-note">Review controls only — not part of the proposed UI. Screenshots use ?capture=1 to hide this panel. Sign in and Get Premium are inert in this study: no auth or payment code is proposed.</p>
    </div>`;
  }

  const renderThemeToggle = () =>
    `<div class="theme-slot"><button type="button" class="theme-toggle" data-action="theme" data-testid="theme-toggle" aria-label="${theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}" title="${theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}">${icon(theme === "dark" ? "sun" : "moon", 20)}</button></div>`;

  function renderShell(content, opts) {
    const active = opts.active || "you";
    const crumb = opts.crumb || "You";
    return `<div class="shell">
      ${renderSidebar(active)}
      <div class="main">
        ${renderTopbar(crumb)}
        <div class="content"><main class="hub" id="main-content">${content}</main></div>
      </div>
      ${renderTabBar(active)}
    </div>`;
  }

  function accountChip() {
    if (state.account === "guest") {
      return `<div class="account" data-testid="account-chip" data-account="guest"><span class="account-avatar" aria-hidden="true">${icon("user", 16)}</span><span class="account-text"><span class="account-name">Guest</span><span class="account-sub">Not signed in</span></span></div>`;
    }
    if (state.account === "free") {
      return `<div class="account" data-testid="account-chip" data-account="free"><span class="account-avatar" aria-hidden="true">${icon("user", 16)}</span><span class="account-text"><span class="account-name">Marco</span><span class="account-sub">Free account</span></span></div>`;
    }
    return `<div class="account" data-testid="account-chip" data-account="premium"><span class="account-avatar" aria-hidden="true">${icon("user", 16)}</span><span class="account-text"><span class="account-name">Marco</span><span class="account-sub">Premium active</span></span><span class="badge badge-gold">Premium</span></div>`;
  }

  /* ---------------- shared previews ---------------- */
  function miniBoardPreview(playmatId, cardbackId) {
    const mat = playmatUrl(playmatId, theme);
    const back = cardbackUrl(cardbackId);
    return `<div class="board-preview" data-testid="mini-board-preview" style="background-image:url('${mat}')" role="img" aria-label="Table preview with ${esc(findPlaymat(playmatId).shortName)} playmat and ${esc(findCardback(cardbackId).shortName)} card back">
      <div class="mini-row"><b>You</b><span class="preview-cards"><span class="preview-card" style="background-image:url('${art("pouty")}')"></span><span class="preview-card" style="background-image:url('${art("merchant")}')"></span><span class="preview-card back" style="background-image:url('${back}')"></span></span></div>
      <div class="mini-row"><b>Opponent · hidden hand</b><span class="preview-cards"><span class="preview-card back" style="background-image:url('${back}')"></span><span class="preview-card back" style="background-image:url('${back}')"></span><span class="preview-card back" style="background-image:url('${back}')"></span></span></div>
    </div>`;
  }

  function playmatPreview(playmatId) {
    const item = findPlaymat(playmatId);
    return `<div class="preview-stage playmat-stage" data-testid="picker-preview" style="background-image:url('${playmatUrl(playmatId, theme)}')" role="img" aria-label="${esc(item.name)} preview">
      <div class="mini-table">
        <div class="mini-row"><b>Opponent</b><span class="preview-cards"><span class="preview-card back" style="background-image:url('${cardbackUrl(state.savedCardback)}')"></span><span class="preview-card back" style="background-image:url('${cardbackUrl(state.savedCardback)}')"></span></span></div>
        <div class="mini-row"><b>Your side</b><span class="preview-cards"><span class="preview-card" style="background-image:url('${art("viBase")}')"></span><span class="preview-card" style="background-image:url('${art("pouty")}')"></span><span class="preview-card back" style="background-image:url('${cardbackUrl(state.savedCardback)}')"></span></span></div>
      </div>
    </div>`;
  }

  function cardbackPreview(cardbackId) {
    const item = findCardback(cardbackId);
    const back = cardbackUrl(cardbackId);
    return `<div class="preview-stage back-stage" data-testid="picker-preview" role="img" aria-label="${esc(item.name)} preview">
      <span class="big-back" style="background-image:url('${back}')"></span>
      <div class="preview-cards" aria-hidden="true" style="position:absolute;right:12px;bottom:12px"><span class="preview-card back" style="background-image:url('${back}')"></span><span class="preview-card back" style="background-image:url('${back}')"></span><span class="preview-card back" style="background-image:url('${back}')"></span></div>
    </div>`;
  }

  /* ---------------- profile / cosmetics ---------------- */
  function lockedPreviews() {
    const m = (id) => playmatUrl(id, theme);
    const b = cardbackUrl;
    return `<section class="locked-section" data-testid="locked-previews" aria-label="Premium cosmetics preview">
      <article class="locked-tile">
        <div class="locked-tile-head"><h3>Playmat</h3><span class="chip" aria-label="Locked">${icon("lock", 12)} Premium</span></div>
        <div class="locked-thumbs" aria-hidden="true"><span style="background-image:url('${m("playmat-fury")}')"></span><span style="background-image:url('${m("playmat-calm")}')"></span><span style="background-image:url('${m("playmat-order")}')"></span></div>
        <p>Seven fields for your side of the table, from Archive Gold to each domain.</p>
      </article>
      <article class="locked-tile">
        <div class="locked-tile-head"><h3>Card back</h3><span class="chip" aria-label="Locked">${icon("lock", 12)} Premium</span></div>
        <div class="locked-thumbs" aria-hidden="true"><span style="background-image:url('${b("cardback-chaos")}')"></span><span style="background-image:url('${b("cardback-mind")}')"></span><span style="background-image:url('${b("cardback-archive-gold")}')"></span></div>
        <p>Seven backs for your deck, facedown cards and hidden hands. Texture only — never card identity.</p>
      </article>
      <article class="locked-tile">
        <div class="locked-tile-head"><h3>Alt art in decks</h3><span class="chip" aria-label="Locked">${icon("lock", 12)} Premium</span></div>
        <div class="locked-thumbs" aria-hidden="true"><span style="background-image:url('${art("viBase")}')"></span><span style="background-image:url('${art("viAlt")}')"></span><span style="background-image:url('${art("viBase")}')"></span></div>
        <p>Pick an official printing for any card in your deck, with the main printing as the default.</p>
      </article>
    </section>`;
  }

  function renderProfile() {
    const head = `<header class="page-head">
      <div><p class="kicker">You</p><h1 class="page-title">Cosmetics</h1><p class="lede">Make the table yours. Playmats, card backs and alternate art for cards in your deck are part of Premium.</p></div>
      ${accountChip()}
    </header>`;
    if (state.account === "guest") {
      return `${head}
      <section class="notice notice-gold" data-testid="cosmetics-locked" aria-labelledby="locked-title">
        <span class="notice-icon" aria-hidden="true">${icon("lock", 18)}</span>
        <div class="notice-body">
          <h2 class="notice-title" id="locked-title">Cosmetics are a Premium feature</h2>
          <p class="notice-text">Sign in to check whether Premium is active on your account. Practice, decks and casual online play work without an account.</p>
          <div class="notice-actions">
            <button type="button" class="btn btn-primary" data-action="noop" data-testid="premium-cta">Sign in</button>
            <button type="button" class="btn btn-secondary" data-action="noop">Back to profile</button>
          </div>
        </div>
      </section>
      ${lockedPreviews()}
      <p class="hint" style="margin-top:12px">When you play online, opponents and spectators see your card back texture on hidden cards — never the card's name, art or identity.</p>`;
    }
    if (state.account === "free") {
      return `${head}
      <section class="notice notice-gold" data-testid="cosmetics-locked" aria-labelledby="locked-title">
        <span class="notice-icon" aria-hidden="true">${icon("lock", 18)}</span>
        <div class="notice-body">
          <h2 class="notice-title" id="locked-title">Premium isn't active on this account</h2>
          <p class="notice-text">Cosmetics unlock with Premium. During preview, Premium is enabled manually on an account — billing isn't available yet.</p>
          <div class="notice-actions">
            <button type="button" class="btn btn-primary" data-action="premium-info" data-testid="premium-cta" aria-describedby="premium-note">Get Premium</button>
            <button type="button" class="btn btn-secondary" data-action="noop">Back to profile</button>
          </div>
          <p class="hint" id="premium-note" style="margin-top:8px">Premium is checked from your account profile. No purchase is made from this screen.</p>
          ${state.premiumInfo ? `<p class="status-line" role="status" data-testid="premium-info" style="margin-top:8px">${icon("check", 14)} Premium billing isn't available yet. Premium is enabled manually on your account during preview.</p>` : ""}
        </div>
      </section>
      ${lockedPreviews()}`;
    }
    const playmat = findPlaymat(state.savedPlaymat);
    const cardback = findCardback(state.savedCardback);
    const count = altArtCount();
    const altSummary =
      count === 0
        ? "All cards use their default printing."
        : `${count} ${count === 1 ? "card uses" : "cards use"} alternate art in ${DECK.name}.`;
    const ctaBlock =
      option === "c"
        ? `<div class="picker-actions" style="margin-top:2px"><button type="button" class="btn btn-primary" data-action="go-state" data-state="playmats" data-testid="customize-cosmetics">Customize cosmetics</button><button type="button" class="btn btn-secondary" data-action="go-state" data-state="deck-editor">Open deck editor</button></div>`
        : "";
    const deckCallout =
      option === "b"
        ? `<p class="callout" data-testid="deck-first-callout"><span>Alt art and table style are edited in the deck editor, ready for the next match.</span><button type="button" class="btn btn-secondary" data-action="go-state" data-state="deck-editor">Open deck editor</button></p>`
        : "";
    const summary = `<section class="cosmetics-summary card" data-testid="cosmetics-summary" aria-labelledby="summary-title">
      <div class="deck-contents-head"><h2 class="section-title" id="summary-title">Your table</h2><span class="badge badge-gold">Premium</span></div>
      ${state.savedNotice ? `<p class="status-line" role="status" data-testid="saved-status">${icon("check", 14)} ${esc(state.savedNotice)}</p>` : ""}
      ${ctaBlock}${deckCallout}
      <div class="cosmetics-tiles">
        <article class="cosmetic-tile" data-testid="tile-playmat">
          <div class="cosmetic-tile-head"><p class="cosmetic-tile-name">Playmat</p><span class="chip">${esc(playmat.domain || "Neutral")}</span></div>
          <span class="cosmetic-swatch playmat" style="background-image:url('${playmatUrl(playmat.id, theme)}')" role="img" aria-label="${esc(playmat.name)}"></span>
          <p class="cosmetic-tile-value">${esc(playmat.shortName)}</p>
          <p class="cosmetic-tile-text">${esc(playmat.description)}</p>
          <button type="button" class="btn btn-secondary" data-action="go-state" data-state="playmats" data-testid="change-playmat">Change playmat</button>
        </article>
        <article class="cosmetic-tile" data-testid="tile-cardback">
          <div class="cosmetic-tile-head"><p class="cosmetic-tile-name">Card back</p><span class="chip">${esc(cardback.domain || "Neutral")}</span></div>
          <span class="cosmetic-swatch cardback" style="background-image:url('${cardbackUrl(cardback.id)}')" role="img" aria-label="${esc(cardback.name)}"></span>
          <p class="cosmetic-tile-value">${esc(cardback.shortName)}</p>
          <p class="cosmetic-tile-text">${esc(cardback.description)}</p>
          <button type="button" class="btn btn-secondary" data-action="go-state" data-state="cardbacks" data-testid="change-cardback">Change card back</button>
        </article>
        <article class="cosmetic-tile" style="grid-column:1/-1" data-testid="tile-altarts">
          <div class="cosmetic-tile-head"><p class="cosmetic-tile-name">Alt art in decks</p><span class="chip chip-gold">${count} custom</span></div>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="preview-card" style="width:42px;background-image:url('${art("viAlt")}')" aria-hidden="true"></span>
            <div style="min-width:0;flex:1 1 auto"><p class="cosmetic-tile-value" style="margin-bottom:2px">${esc(altSummary)}</p><p class="cosmetic-tile-text">Default printing stays the default (#884). Pick any official printing per card — the deck, preview and table all show it.</p></div>
            <button type="button" class="btn btn-secondary" data-action="go-state" data-state="deck-editor" data-testid="open-deck-art">Open deck editor</button>
          </div>
        </article>
      </div>
      <div class="picker-actions" style="margin-top:2px">
        <button type="button" class="btn btn-secondary" data-action="open-modal" data-modal="loadoutreset" data-testid="reset-cosmetics">Reset cosmetics</button>
        <p class="hint">Playmat and card back save to your account. Alt art saves with its deck.</p>
      </div>
    </section>`;
    const preview = `<section class="conversion-card card" aria-labelledby="table-preview-title">
      <div class="deck-contents-head"><h2 class="section-title" id="table-preview-title">On the table</h2><span class="chip">Preview</span></div>
      ${miniBoardPreview(playmat.id, cardback.id)}
      <p class="hint">Your playmat sits behind your side of the board; your card back covers your deck and facedown cards. In online matches, your opponent sees your playmat on your side and your card back texture on hidden cards.</p>
    </section>`;
    return `${head}<div class="cosmetics-hero">${summary}${preview}</div>`;
  }

  /* ---------------- pickers ---------------- */
  function pickerModel(kind) {
    if (kind === "playmat") {
      const item = findPlaymat(state.draftPlaymat);
      return {
        kind,
        title: "Playmat",
        lede: "Choose the field behind your side of the table. Saved to your account.",
        items: PLAYMATS,
        savedId: state.savedPlaymat,
        draftId: state.draftPlaymat,
        selected: item,
        prefix: "playmat-option-",
        saveAction: "save-playmat",
        resetAction: "reset-default-playmat",
        retryAction: "retry-save-playmat",
        preview: playmatPreview(state.draftPlaymat),
      };
    }
    const item = findCardback(state.draftCardback);
    return {
      kind,
      title: "Card back",
      lede: "Choose the back of your deck, facedown cards and hidden hands. Only the texture is shown — never a card's identity.",
      items: CARDBACKS,
      savedId: state.savedCardback,
      draftId: state.draftCardback,
      selected: item,
      prefix: "cardback-option-",
      saveAction: "save-cardback",
      resetAction: "reset-default-cardback",
      retryAction: "retry-save-cardback",
      preview: cardbackPreview(state.draftCardback),
    };
  }

  function renderPickerTiles(model) {
    const isPlaymat = model.kind === "playmat";
    const tiles = model.items
      .map((item) => {
        const on = item.id === model.draftId;
        const artHtml = isPlaymat
          ? `<span class="option-tile-art playmat" style="background-image:url('${playmatUrl(item.id, theme)}')" role="img" aria-label="${esc(item.name)}"></span>`
          : `<span class="option-tile-backrow"><span class="option-tile-art cardback" style="background-image:url('${cardbackUrl(item.id)}')" role="img" aria-label="${esc(item.name)}"></span></span>`;
        return `<button type="button" role="radio" aria-checked="${on ? "true" : "false"}" class="option-tile" data-action="select-${isPlaymat ? "playmat" : "cardback"}" data-id="${item.id}" data-testid="${model.prefix}${item.id}">
          ${on ? `<span class="option-tile-check" aria-hidden="true">${icon("check", 13)}</span>` : ""}
          ${artHtml}
          <span class="option-tile-copy"><span class="option-tile-name">${esc(item.shortName)}</span><span class="option-tile-desc">${item.default ? "Default · " : ""}${esc(item.description)}</span></span>
        </button>`;
      })
      .join("");
    return `<div class="options-grid" role="radiogroup" aria-label="${isPlaymat ? "Playmat" : "Card back"}" data-testid="${isPlaymat ? "playmat-picker" : "cardback-picker"}">${tiles}</div>`;
  }

  function renderPickerContent(model, opts) {
    const o = opts || {};
    const dirty = model.draftId !== model.savedId;
    const error = state.saveError;
    const preview = `<section class="preview-panel" aria-label="Preview">
      <div class="preview-panel-head">
        <div><p class="selected-line">${dirty ? "Preview · pending save" : "Saved to your account"}</p><p class="preview-name" data-testid="picker-selected-name">${esc(model.selected.name)}</p></div>
        ${dirty ? '<span class="chip chip-warn">Unsaved</span>' : '<span class="chip chip-ok">Saved</span>'}
      </div>
      ${model.preview}
      <div class="preview-meta"><span class="chip">${esc(model.selected.domain || "neutral")}</span><span class="chip">${model.kind === "playmat" ? "Dark + light" : "Texture only"}</span></div>
      <p class="hint">${esc(model.selected.description)}</p>
    </section>`;
    const grid = `<section class="picker-card card" aria-label="Choices">
      ${
        o.deckTabs
          ? `<div class="deck-tabs" role="tablist" aria-label="Table cosmetics">${[
              ["playmat", "Playmat"],
              ["cardback", "Card back"],
            ]
              .map(
                ([key, label]) =>
                  `<button type="button" role="tab" class="deck-tab" aria-selected="${model.kind === key ? "true" : "false"}" data-action="go-state" data-state="${key === "playmat" ? "playmats" : "cardbacks"}" data-testid="table-tab-${key}">${label}</button>`,
              )
              .join("")}</div>`
          : ""
      }
      ${renderPickerTiles(model)}
      <p class="hint">${model.kind === "playmat" ? "Your playmat fills the area behind your Base, runes and piles. Opponents and spectators see it on your side of the table." : "All hidden cards use the same texture. Nothing on the back identifies the card, its owner's hand or the deck order."}</p>
    </section>`;
    const status = error
      ? `<p class="alert-line" role="alert" data-testid="save-error">${icon("close", 14)} ${esc(error)}</p>`
      : "";
    const resetBtn = `<button type="button" class="btn btn-secondary" data-action="${model.resetAction}" data-testid="reset-default">Reset to default</button>`;
    if (o.deckFirst) {
      return `<div class="picker-layout">${preview}${grid}</div>
        <div class="card" style="margin-top:12px;padding:12px 14px"><div class="picker-actions">${resetBtn}<p class="hint">Save deck applies your playmat, card back and alt art together. The default is Archive Gold.</p></div>${status}</div>`;
    }
    if (o.inDrawer) {
      return `<div class="drawer-body">${preview}${grid}${status}
        <div class="drawer-actions">
          <button type="button" class="btn btn-primary" data-action="${error ? model.retryAction : model.saveAction}" data-testid="save-selection">${error ? "Try again" : "Save changes"}</button>
          ${resetBtn}
          <button type="button" class="btn btn-ghost" data-action="close-drawer" data-testid="close-drawer">Close</button>
        </div>
        <p class="hint">Saving keeps your previous selection until you confirm. The default is Archive Gold.</p>
      </div>`;
    }
    return `<button type="button" class="back-link" data-action="go-state" data-state="profile-premium" style="margin-bottom:4px">${icon("chevronLeft", 15)} Cosmetics</button>
      <header class="page-head"><div><p class="kicker">Cosmetics</p><h1 class="page-title">${esc(model.title)}</h1><p class="lede">${esc(model.lede)}</p></div>${accountChip()}</header>
      <div class="picker-layout">${preview}${grid}</div>
      <div class="card" style="margin-top:12px;padding:12px 14px"><div class="picker-actions">
        <button type="button" class="btn btn-primary" data-action="${error ? model.retryAction : model.saveAction}" data-testid="save-selection">${error ? "Try again" : "Save changes"}</button>
        ${resetBtn}<span class="status-slot">${status}</span>
      </div><p class="hint" style="margin-top:6px">Saving keeps your previous selection until you confirm. The default is Archive Gold.</p></div>`;
  }

  /* ---------------- deck editor ---------------- */
  function deckRowArt(row) {
    const printId = state.deckAltArt[row.key];
    const usingAlt = row.prints.length > 1 && printId && printId !== defaultPrint(row);
    return { img: printOf(row, printId).img, usingAlt };
  }

  function renderDeckContents(activeKey) {
    const rows = DECK.main
      .map((row) => {
        const { img, usingAlt } = deckRowArt(row);
        const selected = activeKey === row.key && state.artPanel;
        const badge = usingAlt
          ? '<span class="badge badge-gold">Alternate art</span>'
          : row.prints.length > 1
            ? '<span class="badge">Default printing</span>'
            : "<span>1 printing</span>";
        return `<li class="deck-row" data-testid="deck-row-${row.key}" data-selected="${selected ? "true" : "false"}">
          <span class="deck-row-thumb" style="background-image:url('${img}')" role="img" aria-label="${esc(row.name)} art"></span>
          <span class="deck-row-copy"><span class="deck-row-name">${esc(row.name)}</span><span class="deck-row-meta">${badge}</span></span>
          <span class="deck-row-count">×${row.count}</span>
          <button type="button" class="btn btn-secondary" data-action="open-art" data-card="${row.key}" data-testid="art-button-${row.key}" aria-label="Card art for ${esc(row.name)}">${icon("image", 14)} Art</button>
        </li>`;
      })
      .join("");
    const runes = DECK.runes
      .map(
        (row) =>
          `<li class="deck-row"><span class="deck-row-thumb" style="background-image:url('${row.art}')" role="img" aria-label="${esc(row.name)} art"></span><span class="deck-row-copy"><span class="deck-row-name">${esc(row.name)}</span><span class="deck-row-meta"><span>1 printing</span></span></span><span class="deck-row-count">×${row.count}</span></li>`,
      )
      .join("");
    const battlefields = DECK.battlefields
      .map(
        (row) =>
          `<li class="deck-row"><span class="deck-row-thumb" style="background-image:url('${row.art}')" role="img" aria-label="${esc(row.name)} art"></span><span class="deck-row-copy"><span class="deck-row-name">${esc(row.name)}</span><span class="deck-row-meta"><span>Battlefield</span></span></span></li>`,
      )
      .join("");
    return `<section class="deck-contents" data-testid="deck-contents" aria-label="Deck contents">
      <div class="deck-contents-head"><h2 class="section-title">Deck contents</h2><span>Choose Art on any card</span></div>
      <div class="deck-group"><p class="deck-group-label">Main Deck</p><ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px">${rows}</ul></div>
      <div class="deck-group"><p class="deck-group-label">Runes</p><ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px">${runes}</ul></div>
      <div class="deck-group"><p class="deck-group-label">Battlefields</p><ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px">${battlefields}</ul></div>
    </section>`;
  }

  function artPanelContent(inDrawer) {
    const row = BY_KEY[state.artCard] || DECK.main[0];
    const hasAlt = row.prints.length > 1;
    const draft = printOf(row, state.artDraft);
    if (!hasAlt) {
      const html = `<section class="art-panel" data-testid="art-panel" aria-label="Card art">
        <div class="art-panel-head"><div><h2 class="art-panel-title">Card art — ${esc(row.name)}</h2><p class="art-panel-sub">${esc(row.type)}</p></div>${inDrawer ? "" : `<button type="button" class="btn btn-ghost btn-icon" data-action="close-art" data-testid="close-art" aria-label="Close card art">${icon("close", 16)}</button>`}</div>
        <div class="no-alt" data-testid="no-alt-note">
          <span class="art-preview-card" style="background-image:url('${row.base}')" role="img" aria-label="${esc(row.name)} default printing"></span>
          <span class="badge">No alternate art</span>
          <p><strong>${esc(row.name)}</strong> has one official printing (${esc(row.prints[0].meta)}). It always uses the default printing.</p>
        </div>
        ${inDrawer ? "" : `<div class="art-panel-actions"><button type="button" class="btn btn-secondary" data-action="close-art" data-testid="done-art">Done</button></div>`}
      </section>`;
      return { title: `Card art — ${row.name}`, sub: row.type, html, hasAlt: false, row };
    }
    const options = row.prints
      .map(
        (
          print,
          index,
        ) => `<button type="button" role="radio" aria-checked="${print.id === state.artDraft ? "true" : "false"}" class="art-option" data-action="select-art" data-print="${print.id}" data-testid="art-option-${print.id}">
          ${state.artDraft === print.id ? `<span class="option-tile-check" aria-hidden="true">${icon("check", 13)}</span>` : ""}
          <span class="art-option-card" style="background-image:url('${print.img}')" role="img" aria-label="${esc(row.name)} ${esc(print.label)}"></span>
          <span class="art-option-name">${esc(print.label)}</span>
          <span class="art-option-meta">${index === 0 ? '<span class="badge">Default</span>' : '<span class="badge badge-gold">Alt art</span>'}<span>${esc(print.meta)}</span></span>
        </button>`,
      )
      .join("");
    const html = `<section class="art-panel" data-testid="art-panel" aria-label="Card art">
      <div class="art-panel-head"><div><h2 class="art-panel-title">Card art — ${esc(row.name)}</h2><p class="art-panel-sub">${esc(row.type)}</p></div>${inDrawer ? "" : `<button type="button" class="btn btn-ghost btn-icon" data-action="close-art" data-testid="close-art" aria-label="Close card art">${icon("close", 16)}</button>`}</div>
      <div class="art-compare" role="radiogroup" aria-label="Official printings for ${esc(row.name)}">${options}</div>
      <div class="art-preview-big" data-testid="art-preview">
        <span class="art-preview-card" data-testid="art-preview-card" style="background-image:url('${draft.img}')" role="img" aria-label="${esc(row.name)} ${esc(draft.label)} large preview"></span>
        <div class="art-preview-facts"><span class="chip chip-gold">${esc(draft.label)}</span><span class="chip">${esc(draft.meta)}</span><span class="chip">5:7 full card</span></div>
        <p class="hint">Full official card image: name, cost and Might stay in their printed places; the table overlays stay unchanged.</p>
      </div>
      ${
        inDrawer
          ? ""
          : `<div class="art-panel-actions">
        <button type="button" class="btn btn-secondary" data-action="open-zoom" data-testid="open-zoom">${icon("zoomIn", 14)} Zoom</button>
        <button type="button" class="btn btn-secondary" data-action="reset-art" data-testid="reset-art"${state.artDraft === defaultPrint(row) ? " disabled" : ""}>Use default printing</button>
        <button type="button" class="btn btn-secondary" data-action="open-modal" data-modal="altreset" data-testid="open-alt-reset">Reset alt arts</button>
        <button type="button" class="btn btn-secondary" data-action="close-art" data-testid="done-art">Done</button>
      </div>
      <p class="hint">Changes are part of the deck draft. Save deck applies them to the deck, its preview and your table.</p>`
      }
    </section>`;
    return { title: `Card art — ${row.name}`, sub: row.type, html, hasAlt: true, row };
  }

  function deckHead(activeTab, title) {
    const tabs = [
      ["cards", "Cards", 'data-action="go-state" data-state="deck-editor"'],
      ["art", "Art", `data-action="open-art" data-card="${state.artCard}"`],
      ["table", "Table", 'data-action="go-state" data-state="playmats"'],
    ]
      .map(
        ([key, label, attrs]) =>
          `<button type="button" role="tab" class="deck-tab" aria-selected="${activeTab === key ? "true" : "false"}" ${attrs} data-testid="deck-tab-${key}">${label}</button>`,
      )
      .join("");
    return `<button type="button" class="back-link" data-action="go-state" data-state="profile-premium" style="margin-bottom:4px">${icon("chevronLeft", 15)} Decks</button>
      <header class="page-head"><div><p class="kicker">Decks</p><h1 class="page-title">${esc(title || "Edit deck")}</h1></div>${accountChip()}</header>
      <div class="deck-head">
        <div class="deck-head-main"><h2 class="deck-head-title">${esc(DECK.name)}</h2>
          <div class="deck-head-meta"><span>${esc(DECK.legend)}</span><span class="badge badge-ok">Legal</span>${altArtCount() > 0 ? `<span class="badge badge-gold" data-testid="alt-art-count">${altArtCount()} alternate art</span>` : ""}</div>
        </div>
        <div class="deck-head-actions">
          <button type="button" class="btn btn-primary" data-action="save-deck" data-testid="save-deck">Save deck</button>
          <button type="button" class="btn btn-secondary" data-action="noop">${icon("play", 14)} Play</button>
        </div>
      </div>
      ${state.deckNotice ? `<p class="status-line" role="status" data-testid="deck-status" style="margin-top:8px">${icon("check", 14)} ${esc(state.deckNotice)}</p>` : ""}
      <div class="deck-tabs" role="tablist" aria-label="Deck editor sections">${tabs}</div>`;
  }

  function artSummary() {
    return `<aside class="art-panel" data-testid="deck-art-summary" aria-label="Deck art">
      <div class="art-panel-head"><div><h2 class="art-panel-title">Card art</h2><p class="art-panel-sub">Official printings only. The main printing (#884) stays the default.</p></div></div>
      <div class="art-preview-big">
        <span class="art-preview-card" style="background-image:url('${art("viAlt")}')" role="img" aria-label="Vi - Destructive alternate art"></span>
        <div class="art-preview-facts"><span class="chip chip-gold">Alternate art</span><span class="chip">PR 036a · Promo</span></div>
      </div>
      <p class="hint">${altArtCount() === 0 ? "All cards use their default printing." : `${altArtCount()} ${altArtCount() === 1 ? "card uses" : "cards use"} alternate art.`} Choose <strong>Art</strong> on any card to compare printings, zoom the full card or reset to default.</p>
      <div class="art-panel-actions"><button type="button" class="btn btn-secondary" data-action="open-art" data-card="vi" data-testid="open-art-vi">${icon("image", 14)} Edit Vi - Destructive art</button>${altArtCount() > 0 ? '<button type="button" class="btn btn-secondary" data-action="open-modal" data-modal="altreset" data-testid="open-alt-reset">Reset alt arts</button>' : ""}</div>
    </aside>`;
  }

  function renderDeckPage(opts) {
    const o = opts || {};
    const tab = o.tab || "cards";
    const panel = state.artPanel && !o.hidePanel ? artPanelContent(false) : null;
    if (tab === "table" && o.pickerKind) {
      const model = pickerModel(o.pickerKind);
      return `${deckHead("table", o.title)}<div style="margin-top:12px">${renderPickerContent(model, { deckFirst: true, deckTabs: true })}</div>`;
    }
    const body = panel
      ? `<div class="deck-layout">${renderDeckContents(state.artCard)}${panel.html}</div>`
      : `<div class="deck-layout">${renderDeckContents(panel ? state.artCard : null)}${artSummary()}</div>`;
    return `${deckHead(tab, o.title)}<div style="margin-top:12px">${body}</div>`;
  }

  /* ---------------- drawer + modals ---------------- */
  function drawerLayer(bgHtml, drawerHtml) {
    return `<div class="drawer-layer"><div inert>${stripTestIds(bgHtml)}</div><div class="drawer-scrim" data-action="close-drawer"></div>${drawerHtml}</div>`;
  }

  function renderPickerDrawer(kind) {
    const model = pickerModel(kind);
    return `<aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" data-testid="cosmetics-drawer">
      <div class="drawer-head">
        <div><p class="kicker">Cosmetics · ${esc(model.title)}</p><h2 class="drawer-title" id="drawer-title">${esc(model.title)}</h2><p class="lede">${esc(model.lede)}</p></div>
        <button type="button" class="btn btn-secondary btn-icon" data-action="close-drawer" aria-label="Close cosmetics">${icon("close", 16)}</button>
      </div>
      ${renderPickerContent(model, { inDrawer: true })}
    </aside>`;
  }

  function renderArtDrawer() {
    const panel = artPanelContent(true);
    const actions = panel.hasAlt
      ? `<button type="button" class="btn btn-secondary" data-action="open-zoom" data-testid="open-zoom">${icon("zoomIn", 14)} Zoom</button>
         <button type="button" class="btn btn-secondary" data-action="reset-art" data-testid="reset-art"${state.artDraft === defaultPrint(panel.row) ? " disabled" : ""}>Use default printing</button>
         <button type="button" class="btn btn-secondary" data-action="open-modal" data-modal="altreset" data-testid="open-alt-reset">Reset alt arts</button>`
      : "";
    return `<aside class="drawer" role="dialog" aria-modal="true" aria-label="Card art" data-testid="cosmetics-drawer">
      <div class="drawer-head">
        <div><p class="kicker">Deck · Art</p><h2 class="drawer-title">${esc(panel.title)}</h2><p class="lede">${esc(panel.sub)}</p></div>
        <button type="button" class="btn btn-secondary btn-icon" data-action="close-art" aria-label="Close card art">${icon("close", 16)}</button>
      </div>
      <div class="drawer-body">
        ${state.deckNotice ? `<p class="status-line" role="status" data-testid="deck-status">${icon("check", 14)} ${esc(state.deckNotice)}</p>` : ""}
        ${panel.html}
        <div class="drawer-actions">
          <button type="button" class="btn btn-primary" data-action="save-deck" data-testid="save-deck">Save deck</button>
          ${actions}
          <button type="button" class="btn btn-ghost" data-action="close-art" data-testid="close-art">Close</button>
        </div>
        <p class="hint">Changes are part of the deck draft. Save deck applies them to the deck, its preview and your table.</p>
      </div>
    </aside>`;
  }

  function renderZoomDialog() {
    const row = BY_KEY.vi;
    const base = row.prints[0];
    const alt = row.prints[1];
    const w = Math.round((174 * state.zoom) / 100);
    return `<div class="overlay" data-testid="modal-overlay">
      <div class="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog">
        <div class="dialog-head">
          <div><p class="kicker">Card art · zoom ${state.zoom}%</p><h2 class="dialog-title" id="dialog-title">Vi - Destructive</h2><p class="dialog-sub">Compare full official cards — name, cost and Might stay printed in place.</p></div>
          <button type="button" class="btn btn-secondary btn-icon" data-action="close-modal" data-testid="close-dialog" aria-label="Close zoom">${icon("close", 16)}</button>
        </div>
        <div class="zoom-stage">
          <div class="zoom-col"><p class="zoom-col-label">Default · OGN 036</p><div class="zoom-viewport"><span class="zoom-card" data-testid="zoom-card-default" style="--zoom-w:${w}px;background-image:url('${base.img}')" role="img" aria-label="Vi - Destructive default printing"></span></div></div>
          <div class="zoom-col"><p class="zoom-col-label">Alternate art · PR 036a</p><div class="zoom-viewport"><span class="zoom-card" data-testid="zoom-card-alt" style="--zoom-w:${w}px;background-image:url('${alt.img}')" role="img" aria-label="Vi - Destructive alternate art"></span></div></div>
        </div>
        <div class="zoom-controls">
          <button type="button" class="btn btn-secondary btn-icon" data-action="zoom-out" data-testid="zoom-out" aria-label="Zoom out"${state.zoom <= 80 ? " disabled" : ""}>${icon("zoomOut", 16)}</button>
          <span class="zoom-level" data-testid="zoom-level" role="status" aria-live="polite">${state.zoom}%</span>
          <button type="button" class="btn btn-secondary btn-icon" data-action="zoom-in" data-testid="zoom-in" aria-label="Zoom in"${state.zoom >= 140 ? " disabled" : ""}>${icon("zoomIn", 16)}</button>
          <span class="chip">Full card · 5:7</span>
        </div>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary" data-action="close-modal" data-testid="close-zoom" data-autofocus>Close</button>
          <button type="button" class="btn btn-primary" data-action="use-alt-art" data-testid="use-alt-art">${icon("check", 14)} Use alternate art</button>
        </div>
      </div>
    </div>`;
  }

  function renderAltResetDialog() {
    return `<div class="overlay" data-testid="modal-overlay">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog">
        <div class="dialog-head"><div><p class="kicker">Alt art</p><h2 class="dialog-title" id="dialog-title">Reset alternate arts?</h2></div></div>
        <p class="dialog-text">Every card in <strong>${esc(DECK.name)}</strong> returns to its default printing. Official printings stay available to choose again. Your playmat and card back don't change.</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary" data-action="close-modal" data-testid="close-dialog" data-autofocus>Cancel</button>
          <button type="button" class="btn btn-danger" data-action="confirm-alt-reset" data-testid="confirm-alt-reset">Reset alt arts</button>
        </div>
      </div>
    </div>`;
  }

  function renderLoadoutResetDialog() {
    return `<div class="overlay" data-testid="modal-overlay">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-testid="dialog">
        <div class="dialog-head"><div><p class="kicker">Cosmetics</p><h2 class="dialog-title" id="dialog-title">Reset cosmetics to defaults?</h2></div></div>
        <p class="dialog-text">Your playmat and card back return to <strong>Archive Gold</strong>. Alternate art in decks is not changed.</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary" data-action="close-modal" data-testid="close-dialog" data-autofocus>Cancel</button>
          <button type="button" class="btn btn-danger" data-action="confirm-loadout-reset" data-testid="confirm-loadout-reset">Reset cosmetics</button>
        </div>
      </div>
    </div>`;
  }

  function renderModal(modal) {
    if (modal === "zoom") return renderZoomDialog();
    if (modal === "altreset") return renderAltResetDialog();
    if (modal === "loadoutreset") return renderLoadoutResetDialog();
    return "";
  }

  /* ---------------- match board ---------------- */
  const BATTLEFIELDS = [
    {
      name: "Void Gate",
      art: "voidGate",
      status: "controlled",
      statusLabel: "Controlled by you",
      units: ["merchant", "pouty"],
      facedown: false,
      might: "Might 4 · 2",
    },
    {
      name: "Windswept Hillock",
      art: "hillock",
      status: "contested",
      statusLabel: "Contested",
      units: ["rearguard"],
      facedown: true,
      might: "Might 2 · 2",
    },
    {
      name: "Grove of the God-Willow",
      art: "grove",
      status: "uncontrolled",
      statusLabel: "Uncontrolled",
      units: [],
      facedown: false,
      might: "Might 0 · 0",
    },
  ];
  const UNIT_NAMES = {
    merchant: "Traveling Merchant",
    pouty: "Pouty Poro",
    rearguard: "Legion Rearguard",
    viBase: "Vi - Destructive",
    gust: "Gust",
    flash: "Flash",
    disintegrate: "Disintegrate",
  };

  const BOARD_FIXTURES = {
    practice: {
      title: "Practice match against the bot",
      modeLabel: "Practice",
      opponent: "Bot",
      yourName: "You",
      opponentPlaymat: "playmat-archive-gold",
      opponentCardback: "cardback-archive-gold",
      undo: true,
      primary: "End Turn",
      turn: "Turn 3",
      priority: "Your Priority",
      sub: "Chain 1 · 2 Energy",
      log: [
        ["Turn 3 · You", "You played Vi - Destructive to Base."],
        ["Turn 3 · Bot", "Bot played Gust."],
        ["Turn 3 · You", "You scored at Void Gate."],
      ],
      current: "You gained Focus at Windswept Hillock.",
    },
    online: {
      title: "Online match against Bia",
      modeLabel: "Online · Casual",
      opponent: "Bia",
      yourName: "You",
      opponentPlaymat: "playmat-calm",
      opponentCardback: "cardback-mind",
      undo: false,
      primary: "End Turn",
      turn: "Turn 3",
      priority: "Your Priority",
      sub: "Chain 1 · 2 Energy · vs Bia",
      log: [
        ["Turn 3 · You", "You played Vi - Destructive to Base."],
        ["Turn 3 · Bia", "Bia played Gust."],
        ["Turn 3 · Bia", "Bia scored at Windswept Hillock."],
      ],
      current: "You gained Focus at Grove of the God-Willow.",
    },
    spectator: {
      title: "Watching: Marco vs Bia",
      modeLabel: "Watching · Read-only",
      opponent: "Player 2",
      yourName: "Player 1",
      opponentPlaymat: "playmat-calm",
      opponentCardback: "cardback-mind",
      undo: false,
      primary: null,
      turn: "Turn 3",
      priority: "Watching",
      sub: "Read-only board · no hands shown",
      log: [
        ["Turn 3 · Player 1", "Player 1 played Vi - Destructive to Base."],
        ["Turn 3 · Player 2", "Player 2 played Gust."],
        ["Turn 3 · Player 2", "Player 2 scored at Windswept Hillock."],
      ],
      current: "Player 1 gained Focus at Grove of the God-Willow.",
    },
  };

  function hiddenBacks(count, cardbackId) {
    let html = "";
    for (let i = 0; i < count; i += 1) {
      html += `<span class="hand-back" data-hidden-card="true" data-cardback="${esc(cardbackId)}" role="img" aria-label="Hidden card" style="background-image:url('${cardbackUrl(cardbackId)}')"></span>`;
    }
    return html;
  }

  function pile(zone, count, cardbackId, ownerLabel, testid) {
    return `<span class="pile" role="img" aria-label="${esc(ownerLabel)}: ${esc(zone)}, ${count} ${count === 1 ? "card" : "cards"}">
      <span class="pile-back"${testid ? ` data-testid="${testid}"` : ""} data-cardback="${esc(cardbackId)}" style="background-image:url('${cardbackUrl(cardbackId)}')"></span>
      <b>${count}</b><span class="pile-label">${esc(zone)}</span>
    </span>`;
  }

  function faceCard(key, extraClass) {
    return `<span class="board-card${extraClass ? ` ${extraClass}` : ""}" role="img" aria-label="${esc(UNIT_NAMES[key] || key)}" style="background-image:url('${art(key)}')"></span>`;
  }

  function renderSide(mode, side) {
    const fx = BOARD_FIXTURES[mode];
    const spec =
      side === "opponent"
        ? {
            cls: "side side-opponent",
            owner: "opponent",
            name: fx.opponent,
            playmat: fx.opponentPlaymat,
            cardback: fx.opponentCardback,
            label: `${fx.opponent} side`,
            playmatLabel: `${fx.opponent} playmat`,
            deckTestid: "opponent-deck-back",
            hideHand: mode !== "spectator",
            openHand: mode === "spectator",
            deckCount: 21,
            runeCount: 8,
            base: ["pouty", "rearguard"],
            points: 2,
          }
        : {
            cls: "side side-you",
            owner: "you",
            name: fx.yourName,
            playmat: state.savedPlaymat,
            cardback: state.savedCardback,
            label: `${fx.yourName} side`,
            playmatLabel: mode === "spectator" ? "Player 1 playmat" : "Your playmat",
            deckTestid: "your-deck-back",
            hideHand: false,
            openHand: false,
            deckCount: 24,
            runeCount: 7,
            base: ["merchant", "viBase"],
            points: 3,
          };
    const pips = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((i) => `<i class="${i < spec.points ? "on" : ""}"></i>`)
      .join("");
    return `<section class="${spec.cls}" data-testid="${side === "opponent" ? "opponent-side" : "your-side"}" data-playmat="${esc(spec.playmat)}" data-cardback="${esc(spec.cardback)}" aria-label="${esc(spec.label)}">
      <div class="mat" data-testid="${side === "opponent" ? "opponent-playmat" : "your-playmat"}" data-playmat="${esc(spec.playmat)}" role="img" aria-label="${esc(spec.playmatLabel)}" style="background-image:url('${playmatUrl(spec.playmat, theme)}')"></div>
      <div class="side-head">
        <span class="plate"><b>${esc(spec.name)}</b><span class="points" aria-label="${spec.points} points">${pips}</span></span>
        ${spec.hideHand ? `<span class="side-hand" aria-label="Hidden hand" data-hidden-hand="true" data-cardback="${esc(spec.cardback)}">${hiddenBacks(5, spec.cardback)}</span>` : ""}
        ${spec.openHand ? `<span class="side-hand" data-testid="opponent-hand" aria-label="${esc(spec.name)} hand">${["gust", "flash", "disintegrate", "viBase", "pouty"].map((key) => `<span class="hand-back face" role="img" aria-label="${esc(UNIT_NAMES[key])}" style="background-image:url('${art(key)}')"></span>`).join("")}</span>` : ""}
      </div>
      <div class="zones">
        <div class="zone-base" aria-label="${esc(spec.name)} Base">${spec.base.map((key) => faceCard(key)).join("")}</div>
        <div class="rune-row" aria-label="Runes">${[0, 1, 2, 3]
          .map(
            (i) =>
              `<span class="rune-card" role="img" aria-label="Rune" style="background-image:url('${art(i % 2 === 0 ? "furyRune" : "chaosRune")}')"></span>`,
          )
          .join("")}</div>
        <div class="piles">
          ${pile("Main Deck", spec.deckCount, spec.cardback, spec.name, spec.deckTestid)}
          ${pile("Rune Deck", spec.runeCount, spec.cardback, spec.name, "")}
          ${pile("Trash", 4, spec.cardback, spec.name, "")}
        </div>
      </div>
    </section>`;
  }

  function renderBattlefields(mode) {
    const fx = BOARD_FIXTURES[mode];
    const cards = BATTLEFIELDS.map((bf, index) => {
      const units = bf.units.map((key) => faceCard(key)).join("");
      const facedown = bf.facedown
        ? `<span class="board-card back facedown" data-hidden-card="true" data-testid="facedown-card" data-cardback="${esc(fx.opponentCardback)}" role="img" aria-label="Facedown card" style="background-image:url('${cardbackUrl(fx.opponentCardback)}')"></span>`
        : "";
      const statusClass = bf.status === "contested" ? "chip chip-gold" : "chip";
      return `<article class="battlefield" data-testid="battlefield-${index}" data-status="${bf.status}" aria-label="${esc(bf.name)}">
        <div class="bf-head"><span class="bf-name">${esc(bf.name)}</span><span class="${statusClass}">${esc(bf.statusLabel)}</span></div>
        <div class="bf-art" role="img" aria-label="${esc(bf.name)} artwork" style="background-image:url('${art(bf.art)}')"></div>
        <div class="bf-units">${units}${facedown}</div>
        <div class="bf-chips"><span class="bf-might">${esc(bf.might)}</span><span class="chip">${bf.facedown ? "1 facedown" : units ? "2 units" : "No units"}</span></div>
      </article>`;
    }).join("");
    return `<section class="battlefields" aria-label="Battlefields" data-testid="battlefields">${cards}</section>`;
  }

  function renderBoard(mode) {
    const fx = BOARD_FIXTURES[mode];
    const readOnly = mode === "spectator";
    const handCards = ["gust", "flash", "disintegrate", "viBase", "pouty"];
    const handHtml = handCards
      .map((key, index) =>
        readOnly
          ? `<span class="hand-card" role="img" aria-label="${esc(UNIT_NAMES[key] || key)}" style="background-image:url('${art(key)}')"></span>`
          : `<button type="button" class="hand-card${index === 1 ? " playable" : ""}" data-hand-card="true" aria-label="${esc(UNIT_NAMES[key] || key)}" style="background-image:url('${art(key)}')"></button>`,
      )
      .join("");
    const yourHand = `<div class="hand-row" data-testid="your-hand" aria-label="${readOnly ? "Player 1 hand" : "Your hand"}">${handHtml}</div>`;
    const panelTools = `<div class="panel-tools">
      ${fx.undo ? `<button type="button" class="btn btn-secondary btn-icon" data-action="noop" data-testid="panel-undo" aria-label="Undo" title="Undo">${icon("undo", 16)}</button><button type="button" class="btn btn-secondary btn-icon" data-action="noop" data-testid="panel-redo" aria-label="Redo" title="Redo">${icon("redo", 16)}</button>` : ""}
      <button type="button" class="btn btn-secondary btn-icon" data-action="noop" data-testid="panel-log" aria-label="Log" title="Log">${icon("log", 16)}</button>
      <button type="button" class="btn btn-secondary btn-icon" data-action="noop" data-testid="panel-help" aria-label="Help" title="Help">${icon("help", 16)}</button>
      <button type="button" class="btn btn-secondary btn-icon" data-action="noop" data-testid="panel-setup" aria-label="Setup" title="Setup">${icon("settings", 16)}</button>
    </div>`;
    const logLines = fx.log
      .map(
        ([who, text], index) =>
          `<li${index === fx.log.length - 1 ? "" : ""}><b>${esc(who)}</b> · ${esc(text)}</li>`,
      )
      .join("");
    const primaryDesktop = readOnly
      ? `<button type="button" class="btn btn-secondary" data-action="noop" data-testid="leave-match">Leave</button>`
      : `<button type="button" class="btn btn-primary" data-action="noop" data-testid="end-turn">${esc(fx.primary)}</button>`;
    const panel = `<aside class="side-panel" aria-label="Match panel" data-testid="match-panel">
      <div class="panel-turn">
        <p class="panel-kicker">${esc(fx.modeLabel)} · ${esc(fx.turn)}</p>
        <h2 class="panel-title">${esc(fx.priority)}</h2>
        <p class="panel-sub">${esc(fx.sub)}</p>
      </div>
      ${panelTools}
      <div class="panel-section" data-testid="panel-log-section">
        <h3>Turn log</h3>
        <ul class="log-list">${logLines}<li class="current">${esc(fx.current)}</li></ul>
      </div>
      <div class="panel-section">
        <h3>Deck</h3>
        <p class="panel-sub">${esc(DECK.name)} · ${esc(DECK.legend)}</p>
      </div>
      <div class="panel-end">${primaryDesktop}</div>
    </aside>`;
    const tools = `<div class="mobile-tools" aria-label="Board tools" data-testid="board-tools-mobile">
      <button type="button" class="mobile-tool" data-action="noop" data-testid="mobile-menu" aria-label="Menu" title="Menu">${icon("menu", 18)}</button>
      <button type="button" class="mobile-tool" data-action="noop" data-testid="mobile-log" aria-label="Log" title="Log">${icon("log", 18)}</button>
      <button type="button" class="mobile-tool" data-action="noop" data-testid="mobile-help" aria-label="Help" title="Help">${icon("help", 18)}</button>
      <button type="button" class="mobile-tool" data-action="noop" data-testid="mobile-setup" aria-label="Setup" title="Setup">${icon("settings", 18)}</button>
    </div>`;
    const railLeft = fx.undo
      ? `<div class="mobile-rail-group" aria-label="History">
          <button type="button" class="btn btn-secondary" data-action="noop" data-testid="rail-undo" aria-label="Undo">${icon("undo", 15)}</button>
          <button type="button" class="btn btn-secondary" data-action="noop" data-testid="rail-redo" aria-label="Redo">${icon("redo", 15)}</button>
        </div>`
      : "";
    const railRight = `<div class="mobile-rail-group" aria-label="Turn">
      ${readOnly ? "" : `<button type="button" class="btn btn-primary" data-action="noop" data-testid="mobile-end-turn">${esc(fx.primary)}</button>`}
      <button type="button" class="btn btn-secondary" data-action="noop" data-testid="mobile-leave">${readOnly ? "Leave" : "Leave"}</button>
    </div>`;
    const rail = `<div class="mobile-rail" data-testid="mobile-rail">${railLeft}${railRight}</div>`;
    return `<main class="board-screen" data-testid="match-board" data-mode="${mode}" data-cosmetic-playmat="${esc(state.savedPlaymat)}" data-cosmetic-cardback="${esc(state.savedCardback)}">
      <section class="board-stage" data-testid="board-stage" aria-label="Match board">
        <h1 class="sr-only">${esc(fx.title)}</h1>
        <span class="mobile-turn" data-testid="mobile-turn">${readOnly ? "Watching · Read-only" : `${esc(fx.turn)} · ${esc(fx.priority)}`}</span>
        ${tools}
        <div class="board-canvas" data-testid="board-canvas">
          ${renderSide(mode, "opponent")}
          ${renderBattlefields(mode)}
          ${renderSide(mode, "you")}
          ${yourHand}
        </div>
      </section>
      ${panel}
      ${rail}
    </main>`;
  }

  /* ---------------- page assembly ---------------- */
  function pageForView() {
    if (state.view === "profile") {
      return renderShell(renderProfile(), { active: "you", crumb: "You" });
    }
    if (state.view === "playmats" || state.view === "cardbacks") {
      const kind = state.view === "playmats" ? "playmat" : "cardback";
      if (option === "b") {
        return renderShell(renderDeckPage({ title: "Edit deck", tab: "table", pickerKind: kind }), {
          active: "decks",
          crumb: "Decks",
        });
      }
      return renderShell(renderPickerContent(pickerModel(kind), {}), {
        active: "you",
        crumb: "Cosmetics",
      });
    }
    if (state.view === "deck") {
      const tab = state.artPanel ? "art" : "cards";
      return renderShell(renderDeckPage({ title: "Edit deck", tab, hidePanel: false }), {
        active: "decks",
        crumb: "Decks",
      });
    }
    return "";
  }

  function render() {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.capture = capture ? "1" : "";
    let html = "";
    if (state.view === "board") {
      html = renderBoard(state.boardMode);
    } else if (state.modal) {
      html = `<div data-modal-base inert>${pageForView()}</div>${renderModal(state.modal)}`;
    } else if (option === "c" && state.view === "playmats") {
      html = drawerLayer(
        renderShell(renderProfile(), { active: "you", crumb: "You" }),
        renderPickerDrawer("playmat"),
      );
    } else if (option === "c" && state.view === "cardbacks") {
      html = drawerLayer(
        renderShell(renderProfile(), { active: "you", crumb: "You" }),
        renderPickerDrawer("cardback"),
      );
    } else if (option === "c" && state.view === "deck" && state.artPanel) {
      html = drawerLayer(
        renderShell(renderDeckPage({ title: "Edit deck", tab: "cards", hidePanel: true }), {
          active: "decks",
          crumb: "Decks",
        }),
        renderArtDrawer(),
      );
    } else {
      html = pageForView();
    }
    const app = document.getElementById("app");
    app.innerHTML = html + (capture ? "" : renderThemeToggle() + renderDemo());
    if (!capture) {
      const auto = document.querySelector("[data-autofocus]");
      if (auto) auto.focus({ preventScroll: true });
    }
  }

  function saveLoadout(kind) {
    state.saveError = null;
    if (kind === "playmat") state.savedPlaymat = state.draftPlaymat;
    else state.savedCardback = state.draftCardback;
    state.savedNotice = "Cosmetics saved.";
    state.view = "profile";
    state.modal = null;
    stateName = "saved";
  }

  /* ---------------- events ---------------- */
  document.addEventListener("click", (event) => {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    if (target.tagName === "A") event.preventDefault();
    switch (action) {
      case "noop":
        return;
      case "demo-toggle":
        demoOpen = !demoOpen;
        break;
      case "demo-close":
        demoOpen = false;
        break;
      case "state":
        applyState(target.dataset.state);
        render();
        window.scrollTo(0, 0);
        return;
      case "theme":
        theme = theme === "dark" ? "light" : "dark";
        break;
      case "go-state":
        applyState(target.dataset.state);
        render();
        window.scrollTo(0, 0);
        return;
      case "premium-info":
        state.premiumInfo = true;
        break;
      case "select-playmat":
        state.draftPlaymat = target.dataset.id;
        break;
      case "select-cardback":
        state.draftCardback = target.dataset.id;
        break;
      case "reset-default-playmat":
        state.draftPlaymat = "playmat-archive-gold";
        break;
      case "reset-default-cardback":
        state.draftCardback = "cardback-archive-gold";
        break;
      case "save-playmat":
      case "retry-save-playmat":
        saveLoadout("playmat");
        break;
      case "save-cardback":
      case "retry-save-cardback":
        saveLoadout("cardback");
        break;
      case "open-art": {
        const key = BY_KEY[target.dataset.card] ? target.dataset.card : "vi";
        state.artCard = key;
        state.artPanel = true;
        state.view = "deck";
        state.modal = null;
        state.deckNotice = null;
        state.artDraft = state.deckAltArt[key] || defaultPrint(BY_KEY[key]);
        break;
      }
      case "close-art":
        state.artPanel = false;
        if (state.view === "deck") state.artCard = "vi";
        break;
      case "select-art":
        state.artDraft = target.dataset.print;
        break;
      case "reset-art":
        state.artDraft = defaultPrint(BY_KEY[state.artCard]);
        break;
      case "save-deck": {
        state.saveError = null;
        if (state.view === "playmats" || state.view === "cardbacks") {
          state.savedPlaymat = state.draftPlaymat;
          state.savedCardback = state.draftCardback;
          state.deckNotice = "Deck saved.";
        } else {
          const row = BY_KEY[state.artCard];
          state.deckAltArt[row.key] = state.artDraft;
          state.deckNotice = "Deck saved.";
        }
        break;
      }
      case "open-zoom":
        state.modal = "zoom";
        state.zoom = 100;
        break;
      case "close-modal":
        state.modal = null;
        break;
      case "zoom-in":
        state.zoom = Math.min(140, state.zoom + 15);
        break;
      case "zoom-out":
        state.zoom = Math.max(80, state.zoom - 15);
        break;
      case "use-alt-art":
        state.artDraft = "pr-036a";
        state.deckAltArt.vi = "pr-036a";
        state.modal = null;
        state.deckNotice = "Alternate art saved to deck.";
        break;
      case "confirm-alt-reset":
        for (const row of DECK.main) state.deckAltArt[row.key] = defaultPrint(row);
        state.artDraft = defaultPrint(BY_KEY[state.artCard]);
        state.modal = null;
        state.artPanel = false;
        state.deckNotice = "Alt arts reset to default printing.";
        stateName = "deck-editor";
        break;
      case "confirm-loadout-reset": {
        state.modal = null;
        state.savedPlaymat = "playmat-archive-gold";
        state.savedCardback = "cardback-archive-gold";
        state.savedNotice = "Cosmetics reset to defaults.";
        state.view = "profile";
        stateName = "saved";
        break;
      }
      case "open-modal":
        state.modal = target.dataset.modal;
        break;
      case "close-drawer":
        if (state.view === "playmats" || state.view === "cardbacks") applyState("profile-premium");
        else if (state.view === "deck" && state.artPanel) state.artPanel = false;
        else applyState("profile-premium");
        break;
      default:
        break;
    }
    render();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (state.modal) {
      state.modal = null;
      render();
    } else if (demoOpen) {
      demoOpen = false;
      render();
    }
  });

  applyState(stateName);
  render();
})();
