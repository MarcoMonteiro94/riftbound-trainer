/* Proposal mockups for issue #996 — play hub (/online) craft study.
   Shared state machine, shell chrome, option layouts and review controls.
   Design only: nothing here ships in production. */

(function () {
  "use strict";

  const ART = "../../../../scripts/play/art/";
  const DECK_ORDER = ["starter:annie", "starter:garen", "saved:spellstorm", "saved:budget"];
  const DECKS = {
    "starter:annie": {
      id: "starter:annie",
      name: "Annie – Dark Child",
      kind: "Starter",
      legend: "Annie – Dark Child",
      legal: true,
      issues: [],
      art: ART + "large__front__ogs__017__annie-dark-child-starter.webp",
    },
    "starter:garen": {
      id: "starter:garen",
      name: "Garen – Might of Demacia",
      kind: "Starter",
      legend: "Garen – Might of Demacia",
      legal: true,
      issues: [],
      art: ART + "large__front__ogs__023__garen-might-of-demacia-starter.webp",
    },
    "saved:spellstorm": {
      id: "saved:spellstorm",
      name: "Spellstorm Control",
      kind: "Saved",
      legend: "Annie – Dark Child",
      legal: true,
      issues: [],
      art: ART + "large__front__ogs__017__annie-dark-child-starter.webp",
    },
    "saved:budget": {
      id: "saved:budget",
      name: "Budget Aggro",
      kind: "Saved",
      legend: "Garen – Might of Demacia",
      legal: false,
      issues: ["The Main Deck has 38 cards with the Chosen Champion; the minimum is 40."],
      art: ART + "large__front__ogs__023__garen-might-of-demacia-starter.webp",
    },
  };

  const STATE_DEFS = {
    home: { label: "Home · guest", account: "guest", view: "home" },
    "signed-in": { label: "Home · signed in", account: "signed-in", view: "home" },
    deck: { label: "Choose deck", account: "guest", view: "home", deckPicker: true },
    "deck-invalid": {
      label: "Invalid deck",
      account: "guest",
      view: "home",
      deckPicker: true,
      deckDraft: "saved:budget",
    },
    "casual-queue": {
      label: "Casual queue",
      account: "guest",
      view: "home",
      mode: "casual",
      queue: { kind: "casual", elapsed: 14, hidden: false, paused: false, reconnecting: false },
    },
    "casual-hidden": {
      label: "Queue hidden",
      account: "guest",
      view: "home",
      mode: "casual",
      queue: { kind: "casual", elapsed: 14, hidden: true, paused: false, reconnecting: false },
    },
    "ranked-locked": {
      label: "Ranked · guest",
      account: "guest",
      view: "home",
      mode: "ranked",
    },
    "ranked-queue": {
      label: "Ranked queue",
      account: "signed-in",
      view: "home",
      mode: "ranked",
      queue: { kind: "ranked", elapsed: 14, hidden: false, paused: false, reconnecting: false },
    },
    private: { label: "Create / join", account: "guest", view: "private" },
    room: { label: "Room · copy invite", account: "guest", view: "room" },
    "join-error": {
      label: "Invalid room code",
      account: "guest",
      view: "private",
      joinCode: "ABC",
      joinError: "Enter a room code (4–16 uppercase letters and digits).",
    },
    watch: {
      label: "Watch a match",
      account: "guest",
      view: "watch",
      watchCode: "ABCD2345",
    },
    "in-match": { label: "Match in progress", account: "guest", view: "in-match" },
    result: { label: "Result · rematch", account: "guest", view: "result" },
    error: {
      label: "Network error",
      account: "guest",
      view: "home",
      mode: "casual",
      queueError: "Could not reach the game server. Check your connection and try again.",
    },
    reconnect: {
      label: "Reconnecting",
      account: "guest",
      view: "home",
      mode: "casual",
      queue: { kind: "casual", elapsed: 14, hidden: false, paused: true, reconnecting: true },
    },
  };
  const STATE_ORDER = Object.keys(STATE_DEFS);

  const PAGE_META = {
    home: {
      kicker: "Online",
      title: "Play online",
      lede: "Pick a deck, then play a stranger in Casual or Ranked, or invite a friend.",
    },
    private: {
      kicker: "Play online",
      title: "Private room",
      lede: "Create a room and share the code, or join a friend's room.",
    },
    room: {
      kicker: "Online lobby",
      title: "Room",
      lede: "Share the code or invite link. The match starts when both players are ready.",
    },
    watch: {
      kicker: "Play online",
      title: "Watch a match",
      lede: "Enter a room code to open the table read-only.",
    },
    "in-match": {
      kicker: "Online match",
      title: "Match in progress",
      lede: "Your room is still open. Return to the table to keep playing.",
    },
    result: {
      kicker: "Online match",
      title: "Match result",
      lede: "The result is final for both players.",
    },
  };

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
    play: '<path d="m6 3 14 9-14 9V3Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    library:
      '<rect x="4" y="4" width="4" height="16" rx="1"/><rect x="10" y="4" width="4" height="16" rx="1"/><path d="m16.5 5.5 3 1-3 13-3-1 3-13Z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    users:
      '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.6"/><path d="M18.5 14.5a5.5 5.5 0 0 1 3 5.5"/>',
    trophy:
      '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 5H4v2a3 3 0 0 0 3 3"/><path d="M16 5h4v2a3 3 0 0 1-3 3"/><path d="M12 13v4"/><path d="M8 21h8"/><path d="M10 17h4v4h-4z"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
    swap: '<path d="M4 8h16"/><path d="m7 5-3 3 3 3"/><path d="M20 16H4"/><path d="m17 13 3 3-3 3"/>',
    refresh:
      '<path d="M20 11a8 8 0 0 0-14.5-3.5"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 3.5"/><path d="M20 20v-4h-4"/>',
    wifiOff:
      '<path d="m2 2 20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 13a10 10 0 0 1 4-2.5"/><path d="M15 10.5a10 10 0 0 1 4 2.5"/><path d="M2 9a15 15 0 0 1 5-3"/><path d="M22 9a15 15 0 0 0-11-3.8"/><path d="M12 20h.01"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  };

  function icon(name, size) {
    const s = size || 16;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slug(id) {
    return id.replace(/[^a-z0-9]+/g, "-");
  }

  function deckMeta(deck) {
    if (deck.kind === "Starter") return "Starter deck";
    return `Saved deck · ${deck.legend}`;
  }

  function fmtTime(total) {
    const seconds = Math.max(0, Math.floor(total));
    const mins = Math.floor(seconds / 60);
    return `${mins}:${String(seconds % 60).padStart(2, "0")}`;
  }

  const root = document.getElementById("app");
  const currentOption = document.body.dataset.option || "a";
  const params = new URLSearchParams(window.location.search);
  const capture = params.get("capture") === "1";
  document.documentElement.dataset.capture = capture ? "1" : "0";
  let theme = params.get("theme") === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", theme);
  const initialName = STATE_DEFS[params.get("state")] ? params.get("state") : "home";
  let stateName = initialName;
  let demoOpen = false;
  let state = null;

  function makeState(name) {
    const def = STATE_DEFS[name] || STATE_DEFS.home;
    const next = {
      view: def.view || "home",
      account: def.account || "guest",
      mode: def.mode || "casual",
      deckId: "starter:annie",
      deckPicker: def.deckPicker === true,
      deckDraft: def.deckDraft || (def.deckPicker ? "starter:annie" : null),
      deckHint: false,
      queue: def.queue ? Object.assign({}, def.queue) : null,
      queueError: def.queueError || null,
      joinCode: def.joinCode || "",
      joinName: "",
      joinError: def.joinError || null,
      createName: "",
      createSeed: "",
      practice: false,
      roomCode: "ABCD2345",
      roomReady: false,
      inviteCopied: false,
      watchCode: def.watchCode || "",
      watchError: null,
      watchStatus: null,
      rematchRequested: false,
      notice: null,
      inlineNote: null,
      bTab: "play",
    };
    if (name === "deck-invalid" && currentOption === "c") {
      next.deckId = "saved:budget";
      next.deckPicker = false;
      next.deckDraft = null;
    }
    if (name === "deck" && currentOption === "c") {
      next.deckHint = true;
    }
    return next;
  }

  function applyState(name) {
    stateName = name;
    state = makeState(name);
  }

  /* ---------------- chrome ---------------- */
  function brandMark() {
    return `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" focusable="false"><path d="M16 2 29 16 16 30 3 16z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M16 8.5 23 16l-7 7.5L9 16z" fill="currentColor"/><path d="M16 12.5 19 16l-3 3.5L13 16z" fill="var(--color-bg-deep)"/></svg></span>`;
  }

  function renderSidebar() {
    const signedIn = state.account === "signed-in";
    const nav = [
      ["home", "Home", "home"],
      ["play", "Play", "play"],
      ["cards", "Cards", "layers"],
      ["decks", "Decks", "library"],
    ]
      .map(
        ([key, label, glyph]) =>
          `<a href="#" class="side-link" data-action="noop"${key === "play" ? ' aria-current="page"' : ""}>${icon(glyph, 17)}<span>${label}</span></a>`,
      )
      .join("");
    return `<aside class="sidebar" aria-label="Workspace">
      <a href="#" class="brand" data-action="noop" aria-label="Riftbound Trainer home">
        ${brandMark()}
        <span class="brand-word"><b>RIFTBOUND</b><i>Trainer · Archive</i></span>
      </a>
      <a href="#" class="btn btn-secondary side-cta" data-action="noop">${icon("plus", 15)} Build a deck</a>
      <nav class="side-nav" aria-label="Main">
        <p class="side-label">Workspace</p>
        ${nav}
      </nav>
      <div class="side-foot">
        <div class="side-user">
          <span class="avatar" aria-hidden="true">${icon("user", 16)}</span>
          <span class="side-user-text"><b>${signedIn ? "Marco" : "Guest"}</b><span>${signedIn ? "Signed in" : "Not signed in"}</span></span>
        </div>
        ${signedIn ? "" : `<button type="button" class="btn btn-secondary side-signin" data-action="signin" data-testid="side-signin">Sign in</button>`}
        <p class="side-note">Sign in to keep decks and history across visits. Local play needs no account.</p>
      </div>
    </aside>`;
  }

  function renderTopbar() {
    return `<header class="topbar" data-testid="site-header">
      <div class="top-brand brand">${brandMark()}<span class="brand-word"><b>RIFTBOUND</b><i>Trainer · Archive</i></span></div>
      <div class="crumb">${icon("home", 14)}<span>Workspace</span>${icon("chevronRight", 14)}<b>Online</b></div>
      <a href="#" class="top-search" data-action="noop">${icon("search", 15)}<span>Search the library…</span></a>
    </header>`;
  }

  function renderTabBar() {
    const tabs = [
      ["Home", "home", false],
      ["Cards", "layers", false],
      ["Play", "play", true],
      ["Decks", "library", false],
      ["You", "user", false],
    ]
      .map(([label, glyph, elevated]) => {
        const active = label === "Play";
        const cls = `tab-link${elevated ? " tab-play" : ""}`;
        return `<a href="#" class="${cls}" data-action="noop"${active ? ' aria-current="page"' : ""}>${elevated ? `<span class="tab-play-icon">${icon(glyph, 20)}</span>` : icon(glyph, 20)}<span>${label}</span></a>`;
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
    const options = ["a", "b", "c"]
      .map((o) => {
        const query = `state=${stateName}${theme === "light" ? "&theme=light" : ""}${capture ? "&capture=1" : ""}`;
        return `<a class="demo-link" href="option-${o}.html?${query}" data-testid="demo-option-${o}"${currentOption === o ? ' aria-current="page"' : ""}>Option ${o.toUpperCase()}</a>`;
      })
      .join("");
    return `${fab}
    <div class="demo-panel" id="demo-panel" role="dialog" aria-label="Proposal demo" data-testid="demo-panel">
      <div class="demo-head">
        <p class="demo-title">Proposal demo</p>
        <button type="button" class="demo-btn" data-action="demo-close" data-testid="demo-close">Close</button>
      </div>
      <div><p class="demo-group-label">State</p><div class="demo-grid">${states}</div></div>
      <div><p class="demo-group-label">Option</p><div class="demo-row">${options}</div></div>
      <div><p class="demo-group-label">Theme</p><div class="demo-row"><button type="button" class="demo-btn" data-action="theme" data-testid="demo-theme">Theme: ${theme === "dark" ? "Dark → Light" : "Light → Dark"}</button></div></div>
      <p class="demo-note">Review controls only — not part of the proposed UI. Screenshots use ?capture=1 to hide this panel. In the demo, Sign in simulates a signed-in account; production links to /login.</p>
    </div>`;
  }

  function renderApp() {
    const page = renderPage();
    return `<div class="shell">
      ${renderSidebar()}
      <div class="main">
        ${renderTopbar()}
        <div class="content"><main class="hub" id="main-content"><div class="hub-inner">${page}</div></main></div>
      </div>
      ${renderTabBar()}
      <div class="theme-slot"><button type="button" class="theme-toggle" data-action="theme" data-testid="theme-toggle" aria-label="${theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}" title="${theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}">${icon(theme === "dark" ? "sun" : "moon", 20)}</button></div>
    </div>${capture ? "" : renderDemo()}`;
  }

  /* ---------------- shared pieces ---------------- */
  function renderAccount() {
    if (state.account === "signed-in") {
      return `<div class="account" data-testid="account-chip" data-account="signed-in">
        <span class="account-avatar" aria-hidden="true">${icon("user", 18)}</span>
        <span class="account-text"><span class="account-name">Marco</span><span class="account-sub">Ranked 1240</span></span>
      </div>`;
    }
    return `<div class="account" data-testid="account-chip" data-account="guest">
      <span class="account-avatar" aria-hidden="true">${icon("user", 18)}</span>
      <span class="account-text"><span class="account-name">Guest</span><span class="account-sub">Casual needs no account</span></span>
      <button type="button" class="btn btn-secondary" data-action="signin" data-testid="account-signin">Sign in</button>
    </div>`;
  }

  function renderDeckRow(opts) {
    const options = opts || {};
    const disabled = options.disabled === true;
    const showChange = options.showChange !== false;
    const d = DECKS[state.deckId];
    return `<div class="deck-row" data-testid="deck-summary">
      <span class="deck-art"><img src="${d.art}" alt="" /></span>
      <span class="deck-info">
        <span class="eyebrow">Your deck</span>
        <span class="deck-name" data-testid="selected-deck-name">${esc(d.name)}</span>
        <span class="deck-meta">${esc(deckMeta(d))}</span>
      </span>
      <span class="badge ${d.legal ? "badge-ok" : "badge-bad"}">${d.legal ? "Legal" : "Not legal"}</span>
      ${
        showChange
          ? `<button type="button" class="btn btn-secondary" data-action="deck-change" data-testid="deck-change" aria-label="Change deck" ${disabled ? "disabled" : ""}>${icon("swap", 15)} Change</button>`
          : ""
      }
    </div>`;
  }

  function renderModes(disabled) {
    const guest = state.account !== "signed-in";
    const rankedLocked = guest && state.mode === "ranked";
    return `<div class="modes" role="radiogroup" aria-label="Match mode">
      <button type="button" role="radio" aria-checked="${state.mode === "casual" ? "true" : "false"}" class="mode-tile" data-action="mode" data-mode="casual" data-testid="mode-casual" ${disabled ? "disabled" : ""}>
        <span class="mode-icon" aria-hidden="true">${icon("users", 18)}</span>
        <span class="mode-copy"><span class="mode-title">Casual</span><span class="mode-sub">Play a stranger · No rating</span><span class="mode-note">No account needed</span></span>
      </button>
      <button type="button" role="radio" aria-checked="${state.mode === "ranked" ? "true" : "false"}" class="mode-tile" data-action="mode" data-mode="ranked" data-testid="mode-ranked" ${disabled ? "disabled" : ""}${rankedLocked ? ' aria-describedby="ranked-note"' : ""}>
        <span class="mode-icon" aria-hidden="true">${icon("trophy", 18)}</span>
        <span class="mode-copy"><span class="mode-title">Ranked</span><span class="mode-sub">${guest ? "Play for rating" : "Play for rating · 1240"}</span><span class="mode-note">${guest ? "Needs an account" : "Matched near your rating"}</span></span>
      </button>
    </div>`;
  }

  function renderLockedNotice() {
    return `<div id="ranked-note" class="notice notice-gold" data-testid="ranked-locked">
      <span class="notice-icon" aria-hidden="true">${icon("lock", 16)}</span>
      <div class="notice-body">
        <p class="notice-title">Ranked needs an account</p>
        <p class="notice-text">Ranked uses your account and rating. Sign in to play Ranked — Casual works without an account.</p>
        <div class="notice-actions">
          <button type="button" class="btn btn-primary" data-action="signin" data-testid="signin-ranked">Sign in to play Ranked</button>
          <button type="button" class="btn btn-secondary" data-action="mode" data-mode="casual" data-testid="play-casual">Play Casual instead</button>
        </div>
      </div>
    </div>`;
  }

  function renderIssues(deck) {
    return `<div class="picker-issues" id="deck-issues" data-testid="deck-issues" role="status">
      <p class="picker-issues-title">This deck isn't legal.</p>
      <ul>${deck.issues.map((issue) => `<li>${esc(issue)}</li>`).join("")}</ul>
      <button type="button" class="link-btn" data-action="fix-deck" data-testid="fix-deck">Fix in deck editor</button>
      ${state.inlineNote ? `<p class="hint" role="status" data-testid="inline-note">${esc(state.inlineNote)}</p>` : ""}
    </div>`;
  }

  function renderPicker() {
    const draft = state.deckDraft || state.deckId;
    const d = DECKS[draft];
    const list = DECK_ORDER.map((id) => {
      const item = DECKS[id];
      return `<button type="button" role="radio" aria-checked="${id === draft ? "true" : "false"}" class="deck-option" data-action="deck-pick" data-deck="${id}" data-testid="deck-option-${slug(id)}">
        <span class="deck-art small"><img src="${item.art}" alt="" /></span>
        <span class="deck-opt-info"><span class="deck-opt-name">${esc(item.name)}</span><span class="deck-opt-meta">${esc(deckMeta(item))}</span></span>
        <span class="badge ${item.legal ? "badge-ok" : "badge-bad"}">${item.legal ? "Legal" : "Not legal"}</span>
        <span class="radio-dot" aria-hidden="true"></span>
      </button>`;
    }).join("");
    return `<div class="picker" data-testid="deck-picker">
      <div class="picker-head"><h3 class="picker-title">Choose a deck</h3><span class="hint">Starters and saved decks</span></div>
      <div class="picker-list" role="radiogroup" aria-label="Choose a deck">${list}</div>
      ${d.legal ? "" : renderIssues(d)}
      <div class="picker-actions">
        <button type="button" class="btn btn-primary" data-action="deck-use" data-testid="deck-use" ${d.legal ? "" : 'disabled aria-describedby="deck-issues"'}>Use deck</button>
        <button type="button" class="btn btn-secondary" data-action="deck-cancel" data-testid="deck-cancel">Cancel</button>
      </div>
    </div>`;
  }

  function renderQueuePanel() {
    const q = state.queue;
    const modeLabel = q.kind === "ranked" ? "Ranked" : "Casual";
    const d = DECKS[state.deckId];
    const paused = q.paused;
    const reconnect = q.reconnecting;
    const sub =
      q.kind === "ranked" ? "Near Rating 1240 · Usually under 2 min." : "Usually under a minute.";
    return `${reconnect ? `<p class="banner" role="status" aria-live="polite" data-testid="reconnect-banner">${icon("wifiOff", 14)}<span>Connection lost. Reconnecting… Your search is paused.</span></p>` : ""}
    <div class="queue" data-queue-kind="${q.kind}">
      <div class="queue-head">
        <span class="queue-pulse" aria-hidden="true">${icon("search", 18)}</span>
        <div class="queue-status">
          ${reconnect ? `<p class="queue-title" data-testid="queue-status">Searching for a ${modeLabel} opponent…</p>` : `<p class="queue-title" role="status" aria-live="polite" aria-atomic="true" data-testid="queue-status">Searching for a ${modeLabel} opponent…</p>`}
          <p class="queue-sub">${reconnect ? "Paused while we reconnect." : sub} <span class="chip ${q.kind === "ranked" ? "chip-gold" : ""}">${modeLabel}</span></p>
        </div>
        <div class="queue-timer" role="timer" aria-label="Elapsed ${fmtTime(q.elapsed)}${paused ? ", paused" : ""}" data-paused="${paused ? "true" : "false"}" data-testid="queue-timer">
          <span class="timer-label">${paused ? "Paused" : "Elapsed"}</span>
          <strong class="timer-value" data-elapsed>${fmtTime(q.elapsed)}</strong>
        </div>
      </div>
      <div class="queue-deck">
        <span class="deck-art small"><img src="${d.art}" alt="" /></span>
        <span class="queue-deck-text"><span class="eyebrow">Your deck</span><span class="queue-deck-name">${esc(d.name)}</span><span class="deck-meta">${esc(deckMeta(d))}</span></span>
        <span class="badge ${d.legal ? "badge-ok" : "badge-bad"}">${d.legal ? "Legal" : "Not legal"}</span>
      </div>
      <div class="queue-actions">
        ${reconnect ? `<button type="button" class="btn btn-secondary" data-action="queue-retry" data-testid="queue-retry">${icon("refresh", 15)} Try again</button>` : ""}
        <button type="button" class="btn btn-secondary" data-action="queue-hide" data-testid="queue-hide">Hide</button>
        <button type="button" class="btn btn-secondary" data-action="queue-cancel" data-testid="queue-cancel">Cancel search</button>
      </div>
      <p class="hint">Cancel search to change your deck or mode.</p>
    </div>`;
  }

  function renderQueueBar() {
    const q = state.queue;
    if (!q) return "";
    const modeLabel = q.kind === "ranked" ? "Ranked" : "Casual";
    const meta = q.kind === "ranked" ? "Ranked · Near Rating 1240" : "Casual · No rating";
    return `<div class="queue-bar" data-testid="queue-bar">
      <span class="queue-bar-icon" aria-hidden="true">${icon("search", 16)}</span>
      <div class="queue-bar-info">
        <p class="queue-bar-title" role="status" aria-live="polite" aria-atomic="true" data-testid="queue-status">Searching for a ${modeLabel} opponent…</p>
        <p class="queue-bar-sub">${meta}${q.paused ? " · Paused while we reconnect" : ""}</p>
      </div>
      <span class="queue-bar-timer" role="timer" aria-label="Elapsed ${fmtTime(q.elapsed)}${q.paused ? ", paused" : ""}" data-paused="${q.paused ? "true" : "false"}" data-testid="queue-timer">${icon("clock", 13)}<span data-elapsed>${fmtTime(q.elapsed)}</span></span>
      <div class="queue-bar-actions">
        <button type="button" class="btn btn-secondary" data-action="queue-show" data-testid="queue-show">Show</button>
        ${q.reconnecting ? `<button type="button" class="btn btn-secondary" data-action="queue-retry" data-testid="queue-retry">Try again</button>` : ""}
        <button type="button" class="btn btn-secondary" data-action="queue-cancel" data-testid="queue-cancel">Cancel search</button>
      </div>
    </div>`;
  }

  function renderErrorBlock() {
    return `<div class="alert" role="alert" data-testid="queue-error">
      <p class="alert-title">Could not reach the game server</p>
      <p class="alert-text">Check your connection and try again.</p>
    </div>`;
  }

  function renderFindBody() {
    const head = `<div class="panel-head"><h2 class="panel-title" id="find-title">Find a match</h2><span class="hint">${state.deckPicker ? "Choose a deck." : "Choose a deck, then a mode."}</span></div>`;
    if (state.deckPicker) return `${head}${renderPicker()}`;
    if (state.queue && !state.queue.hidden) return `${head}${renderQueuePanel()}`;
    if (state.queueError) {
      return `${head}<div class="stack">${renderDeckRow({})}${renderModes(false)}${renderErrorBlock()}<div class="cta-row"><button type="button" class="btn btn-primary" data-action="retry-match" data-testid="retry-match">${icon("refresh", 15)} Try again</button><p class="hint">Your deck and mode are kept.</p></div></div>`;
    }
    const guest = state.account !== "signed-in";
    const locked = guest && state.mode === "ranked";
    const d = DECKS[state.deckId];
    const ctaLabel = state.mode === "ranked" ? "Find Ranked match" : "Find Casual match";
    return `${head}
      ${renderDeckRow({})}
      ${renderModes(false)}
      ${
        locked
          ? renderLockedNotice()
          : `<div class="cta-row"><button type="button" class="btn btn-primary" data-action="find-match" data-testid="find-match" ${d.legal ? "" : 'disabled aria-describedby="deck-issues"'}>${icon("search", 16)} ${ctaLabel}</button><p class="hint">You can cancel any time.</p>${state.notice ? `<p class="hint" role="status" data-testid="hub-notice">${esc(state.notice)}</p>` : ""}</div>`
      }`;
  }

  function renderJoinForm(prefix) {
    const codeId = prefix === "private" ? "join-code" : "join-code-inline";
    const errorId = prefix === "private" ? "join-error" : "join-error-inline";
    const buttonId = prefix === "private" ? "join-room" : "join-room-inline";
    return `<form class="inline-form" data-form="join">
      ${
        prefix === "private"
          ? `<label class="field"><span class="label">Your name</span><input class="input" data-field="joinName" data-testid="join-name" value="${esc(state.joinName)}" placeholder="Player 2" maxlength="24" autocomplete="off" /></label>`
          : ""
      }
      <label class="field"><span class="label">Room code</span><input class="input code" data-field="joinCode" data-testid="${codeId}" value="${esc(state.joinCode)}" placeholder="ABCD2345" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-invalid="${state.joinError ? "true" : "false"}"${state.joinError ? ` aria-describedby="${errorId}"` : ""} /></label>
      <button type="submit" class="btn btn-secondary" data-testid="${buttonId}">Join room</button>
    </form>
    ${state.joinError ? `<p class="alert" id="${errorId}" role="alert" data-testid="${errorId}">${esc(state.joinError)}</p>` : ""}`;
  }

  function renderWatchForm(prefix) {
    const codeId = prefix === "private" ? "watch-code" : "watch-code-inline";
    const errorId = prefix === "private" ? "watch-error" : "watch-error-inline";
    const buttonId = prefix === "private" ? "watch-room" : "watch-room-inline";
    return `<form class="inline-form" data-form="watch">
      <label class="field"><span class="label">Room code</span><input class="input code" data-field="watchCode" data-testid="${codeId}" value="${esc(state.watchCode)}" placeholder="ABCD2345" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-invalid="${state.watchError ? "true" : "false"}"${state.watchError ? ` aria-describedby="${errorId}"` : ""} /></label>
      <button type="submit" class="btn btn-secondary" data-testid="${buttonId}">${prefix === "private" ? `${icon("eye", 15)} Watch` : "Watch"}</button>
    </form>
    ${state.watchError ? `<p class="alert" id="${errorId}" role="alert" data-testid="${errorId}">${esc(state.watchError)}</p>` : ""}`;
  }

  function renderFriendCards() {
    return `<section class="panel" aria-labelledby="private-title">
      <h2 id="private-title" class="friend-title">Private room</h2>
      <p class="friend-text">Join with a code or create a room.</p>
      ${renderJoinForm("home")}
      <button type="button" class="btn btn-secondary" data-action="switch-view" data-view="private" data-testid="open-private">${icon("plus", 15)} Create a room</button>
    </section>
    <section class="panel" aria-labelledby="watch-title">
      <h2 id="watch-title" class="friend-title">Watch a match</h2>
      <p class="friend-text">Enter a room code to watch.</p>
      ${renderWatchForm("home")}
    </section>`;
  }

  /* ---------------- option A: Match Finder ---------------- */
  function renderHomeA() {
    if (state.queue && state.queue.hidden) {
      return `<div class="friend-grid">${renderFriendCards()}</div>`;
    }
    return `<section class="panel find-panel" data-testid="find-panel">${renderFindBody()}</section>
      <div class="friend-grid">${renderFriendCards()}</div>`;
  }

  /* ---------------- option B: Two Lanes ---------------- */
  function renderHomeB() {
    const bTab = state.bTab || "play";
    const hidden = state.queue && state.queue.hidden;
    const playContent = hidden
      ? `<div class="panel-head"><h2 class="panel-title">Find a match</h2></div><div class="notice"><span class="notice-icon" aria-hidden="true">${icon("info", 16)}</span><div class="notice-body"><p class="notice-title">Search hidden</p><p class="notice-text">Your search keeps running in the bar above. Show it to see the timer, or cancel it there.</p></div></div>`
      : renderFindBody();
    const privateSection = `<section class="lane-section lane-private" data-section="private" data-active="${bTab === "private" ? "true" : "false"}" aria-labelledby="b-private-title">
      <h3 id="b-private-title" class="lane-section-title">Private room</h3>
      <p class="lane-section-text">Create a room and share the link, or join with a code.</p>
      <button type="button" class="btn btn-secondary" data-action="switch-view" data-view="private" data-testid="open-private">${icon("plus", 15)} Create a room</button>
      ${renderJoinForm("home")}
    </section>`;
    const watchSection = `<section class="lane-section lane-watch" data-section="watch" data-active="${bTab === "watch" ? "true" : "false"}" aria-labelledby="b-watch-title">
      <h3 id="b-watch-title" class="lane-section-title">Watch a match</h3>
      <p class="lane-section-text">Enter a room code to open the table read-only.</p>
      ${renderWatchForm("home")}
    </section>`;
    return `<div class="lane-tabs" role="tablist" aria-label="Ways to play">
        <button type="button" role="tab" class="segment-btn" aria-selected="${bTab === "play" ? "true" : "false"}" data-action="btab" data-tab="play" data-testid="btab-play">Play</button>
        <button type="button" role="tab" class="segment-btn" aria-selected="${bTab === "private" ? "true" : "false"}" data-action="btab" data-tab="private" data-testid="btab-private">Private</button>
        <button type="button" role="tab" class="segment-btn" aria-selected="${bTab === "watch" ? "true" : "false"}" data-action="btab" data-tab="watch" data-testid="btab-watch">Watch</button>
      </div>
      <div class="split" data-btab="${bTab}">
        <div class="lane lane-play" data-lane="play" data-active="${bTab === "play" ? "true" : "false"}">
          <section class="panel find-panel" data-testid="find-panel">${playContent}</section>
        </div>
        <div class="panel lane lane-friend" data-lane="friend" data-active="${bTab !== "play" ? "true" : "false"}">
          <h2 class="panel-title">With a friend</h2>
          ${privateSection}
          ${watchSection}
        </div>
      </div>`;
  }

  /* ---------------- option C: Deck First ---------------- */
  function renderDeckCard(id) {
    const d = DECKS[id];
    const selected = state.deckId === id;
    return `<button type="button" role="radio" aria-checked="${selected ? "true" : "false"}" class="deck-card" data-action="deck-card" data-deck="${id}" data-testid="deck-card-${slug(id)}">
      <span class="deck-art"><img src="${d.art}" alt="" /></span>
      <span class="deck-card-body">
        <span class="deck-card-name">${esc(d.name)}</span>
        <span class="deck-card-meta">${esc(deckMeta(d))}</span>
        <span class="deck-card-foot"><span class="badge ${d.legal ? "badge-ok" : "badge-bad"}">${d.legal ? "Legal" : "Not legal"}</span><span class="badge badge-gold selected-chip">Selected</span></span>
      </span>
    </button>`;
  }

  function renderQuickLinksPanel() {
    return `<section class="panel" aria-labelledby="more-ways-title" data-testid="more-ways">
      <div class="panel-head"><h2 class="panel-title" id="more-ways-title">More ways to play</h2><span class="hint">Create a room, join by code or watch.</span></div>
      <div class="quick-links">
        <button type="button" class="btn btn-secondary" data-action="switch-view" data-view="private" data-testid="switch-private">${icon("users", 15)} Private room</button>
        <button type="button" class="btn btn-secondary" data-action="switch-view" data-view="watch" data-testid="switch-watch">${icon("eye", 15)} Watch a match</button>
      </div>
    </section>`;
  }

  function renderHomeC() {
    if (state.queue && state.queue.hidden) {
      return renderQuickLinksPanel();
    }
    if (state.queue && !state.queue.hidden) {
      return `<section class="panel find-panel" data-testid="find-panel">
        <div class="panel-head"><h2 class="panel-title">Find a match</h2><span class="hint">Searching with your selected deck.</span></div>
        ${renderQueuePanel()}
      </section>${renderQuickLinksPanel()}`;
    }
    const d = DECKS[state.deckId];
    const guest = state.account !== "signed-in";
    const locked = guest && state.mode === "ranked";
    const shelf = `<section class="panel" aria-labelledby="shelf-title">
      <div class="panel-head"><h2 class="panel-title" id="shelf-title">Choose your deck</h2><span class="hint">${state.deckHint ? "Select a deck for your match." : "Starters and saved decks"}</span></div>
      <div class="shelf" role="radiogroup" aria-label="Choose your deck">${DECK_ORDER.map(renderDeckCard).join("")}</div>
      ${d.legal ? "" : renderIssues(d)}
    </section>`;
    let play;
    if (state.queueError) {
      play = `<section class="panel" data-testid="find-panel" aria-label="Find a match">
        <div class="panel-head"><h2 class="panel-title">Find a match</h2></div>
        ${renderErrorBlock()}
        <div class="cta-row"><button type="button" class="btn btn-primary" data-action="retry-match" data-testid="retry-match">${icon("refresh", 15)} Try again</button><p class="hint">Your deck and mode are kept.</p></div>
      </section>`;
    } else {
      const ctaLabel = state.mode === "ranked" ? "Find Ranked match" : "Find Casual match";
      const cta = locked
        ? ""
        : `<div class="cta-col"><button type="button" class="btn btn-primary" data-action="find-match" data-testid="find-match" ${d.legal ? "" : 'disabled aria-describedby="deck-issues"'}>${icon("search", 16)} ${ctaLabel}</button><p class="hint">${d.legal ? "You can cancel any time." : "Fix this deck before playing."}</p>${state.notice ? `<p class="hint" role="status" data-testid="hub-notice">${esc(state.notice)}</p>` : ""}</div>`;
      play = `<section class="panel" aria-label="Match mode" data-testid="play-panel">
        <div class="panel-head"><h2 class="panel-title">Match mode</h2><span class="hint">${guest ? "Ranked needs an account." : "Ranked · 1240"}</span></div>
        ${locked ? `${renderModes(false)}${renderLockedNotice()}` : `<div class="play-row"><div>${renderModes(false)}</div>${cta}</div>`}
      </section>`;
    }
    return `${shelf}${play}${renderQuickLinksPanel()}`;
  }

  /* ---------------- sub views ---------------- */
  function renderPrivateView() {
    return `<div class="subgrid">
      <section class="panel" aria-labelledby="create-title">
        <h2 id="create-title" class="friend-title">Create a room</h2>
        <p class="friend-text">You take Player 1. Your friend joins with the link.</p>
        <form class="form" data-form="create">
          <label class="field"><span class="label">Your name</span><input class="input" data-field="createName" data-testid="create-name" value="${esc(state.createName)}" placeholder="Player 1" maxlength="24" autocomplete="off" /></label>
          <details class="details">
            <summary>${icon("chevronRight", 14)} Room options</summary>
            <div class="details-body">
              <label class="field"><span class="label">Seed (optional)</span><input class="input" data-field="createSeed" data-testid="create-seed" inputmode="numeric" value="${esc(state.createSeed)}" placeholder="Random" maxlength="10" autocomplete="off" /></label>
              <label class="check-field">
                <input type="checkbox" class="checkbox" data-field="practice" data-testid="create-practice" ${state.practice ? "checked" : ""} />
                <span class="check-copy"><span class="check-label">Practice room (Undo)</span><span class="check-hint">Both seats can undo and redo moves. Standard rooms play without Undo.</span></span>
              </label>
            </div>
          </details>
          <button type="submit" class="btn btn-primary" data-testid="create-room">Create room</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="join-title">
        <h2 id="join-title" class="friend-title">Join with code</h2>
        <p class="friend-text">Enter the code from the room link.</p>
        <form class="form" data-form="join">
          <label class="field"><span class="label">Your name</span><input class="input" data-field="joinName" data-testid="join-name" value="${esc(state.joinName)}" placeholder="Player 2" maxlength="24" autocomplete="off" /></label>
          <label class="field"><span class="label">Room code</span><input class="input code" data-field="joinCode" data-testid="join-code" value="${esc(state.joinCode)}" placeholder="ABCD2345" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-invalid="${state.joinError ? "true" : "false"}"${state.joinError ? ' aria-describedby="join-error"' : ""} /></label>
          ${state.joinError ? `<p class="alert" id="join-error" role="alert" data-testid="join-error">${esc(state.joinError)}</p>` : ""}
          <button type="submit" class="btn btn-secondary" data-testid="join-room">Join room</button>
        </form>
      </section>
    </div>`;
  }

  function renderRoomView() {
    const youName = (state.createName || state.joinName || "Player 1").trim() || "Player 1";
    return `<section class="panel" aria-labelledby="room-title">
      <div class="panel-head"><h2 id="room-title" class="panel-title">Private room</h2><span class="badge">Standard room</span></div>
      <div class="room-code-row"><span class="eyebrow">Room code</span><strong class="room-code" data-testid="room-code">${esc(state.roomCode)}</strong></div>
      <div class="inline-form">
        <button type="button" class="btn btn-secondary" data-action="copy-invite" data-testid="copy-invite">${icon("link", 15)} ${state.inviteCopied ? "Link copied" : "Copy invite link"}</button>
        <p class="invite-url" data-testid="invite-url">riftbound.local/online/room/${esc(state.roomCode)}</p>
      </div>
      <p class="hint" role="status" data-testid="copy-status">${state.inviteCopied ? "Invite link copied. Send it to your opponent." : "Share the link or code with your friend."}</p>
      <ul class="seats" aria-label="Seats">
        <li class="seat" data-you="true"><span class="seat-label">You · Player 1</span><span class="seat-name">${esc(youName)}</span><span class="seat-meta">Connected · ${state.roomReady ? "Ready" : "Not ready"}</span></li>
        <li class="seat"><span class="seat-label">Opponent</span><span class="seat-name">Waiting for opponent</span><span class="seat-meta">Empty seat. Share the invite link.</span></li>
      </ul>
      ${renderDeckRow({ disabled: true, showChange: false })}
      <div class="room-actions">
        <button type="button" class="btn btn-primary" data-action="room-ready" data-testid="room-ready" ${state.roomReady ? "disabled" : ""}>Ready</button>
        ${state.roomReady ? `<button type="button" class="btn btn-secondary" data-action="room-unready" data-testid="room-unready">Cancel ready</button>` : ""}
        <button type="button" class="btn btn-secondary" data-action="leave-room" data-testid="leave-room">Leave room</button>
      </div>
      <p class="small" role="status" data-testid="room-status">${state.roomReady ? "You're ready. Waiting for your opponent to get ready…" : "Press Ready when you're set. The match starts when both players are ready."}</p>
    </section>`;
  }

  function renderWatchView() {
    return `<section class="panel" aria-labelledby="watch-panel-title">
      <div class="panel-head"><h2 id="watch-panel-title" class="panel-title">Room code</h2><span class="hint">Read-only view</span></div>
      <form class="form" data-form="watch">
        <label class="field"><span class="label">Room code to watch</span><input class="input code" data-field="watchCode" data-testid="watch-code" value="${esc(state.watchCode)}" placeholder="ABCD2345" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-invalid="${state.watchError ? "true" : "false"}"${state.watchError ? ' aria-describedby="watch-error"' : ""} /></label>
        ${state.watchError ? `<p class="alert" id="watch-error" role="alert" data-testid="watch-error">${esc(state.watchError)}</p>` : ""}
        <button type="submit" class="btn btn-primary" data-testid="watch-room">${icon("eye", 15)} Watch room</button>
      </form>
      <p class="small">Opens the table read-only. You can leave at any time.</p>
      ${state.watchStatus ? `<p class="hint" role="status" data-testid="watch-status">${esc(state.watchStatus)}</p>` : ""}
    </section>`;
  }

  function renderInMatchView() {
    return `<section class="panel" aria-labelledby="in-match-title" data-testid="in-match-panel">
      <div class="panel-head"><h2 id="in-match-title" class="panel-title">Casual match</h2><span class="chip chip-gold">Room ABCD2345</span></div>
      <p class="friend-title">You vs Bia</p>
      <p class="friend-text">Return to the table to keep playing, or leave the room when you're done.</p>
      <div class="room-actions">
        <button type="button" class="btn btn-primary" data-action="return-table" data-testid="return-table">${icon("arrowRight", 15)} Return to table</button>
        <button type="button" class="btn btn-secondary" data-action="leave-room" data-testid="leave-room">Leave room</button>
      </div>
      ${state.inlineNote ? `<p class="hint" role="status" data-testid="inline-note">${esc(state.inlineNote)}</p>` : ""}
    </section>`;
  }

  function renderResultView() {
    return `<section class="panel result-panel" aria-labelledby="result-title" data-testid="result-panel">
      <div class="panel-head"><h2 id="result-title" class="panel-title">Final score</h2><span class="chip">Room ABCD2345</span></div>
      <p class="result-headline">Victory</p>
      <p class="result-score">You 8 – 5 Bia</p>
      <p class="result-meta">Casual match · No rating change</p>
      <div class="result-actions">
        <button type="button" class="btn btn-primary" data-action="rematch" data-testid="result-rematch" ${state.rematchRequested ? "disabled" : ""}>${state.rematchRequested ? "Waiting for Opponent…" : "Rematch"}</button>
        <button type="button" class="btn btn-secondary" data-action="back-home" data-testid="back-play">Back to play</button>
      </div>
      <p class="small" role="status" data-testid="rematch-status">${state.rematchRequested ? "Rematch requested. Waiting for Bia to accept." : "A rematch starts a fresh match with the same decks."}</p>
    </section>`;
  }

  function renderPage() {
    const view = state.view;
    const meta = PAGE_META[view] || PAGE_META.home;
    const back =
      view === "home"
        ? ""
        : `<button type="button" class="back-link" data-action="back-home" data-testid="back-home">${icon("chevronLeft", 15)} Back to play</button>`;
    const head = `<header class="page-head">
      <div class="page-head-copy">
        <p class="kicker">${meta.kicker}</p>
        <h1 class="page-title">${meta.title}</h1>
        <p class="lede">${meta.lede}</p>
      </div>
      ${renderAccount()}
    </header>`;
    const queueBar = state.queue && state.queue.hidden ? renderQueueBar() : "";
    let body = "";
    if (view === "private") body = renderPrivateView();
    else if (view === "room") body = renderRoomView();
    else if (view === "watch") body = renderWatchView();
    else if (view === "in-match") body = renderInMatchView();
    else if (view === "result") body = renderResultView();
    else
      body =
        currentOption === "b"
          ? renderHomeB()
          : currentOption === "c"
            ? renderHomeC()
            : renderHomeA();
    return `${back}${head}${queueBar}${body}`;
  }

  function updateTimers() {
    if (!state.queue) return;
    const text = fmtTime(state.queue.elapsed);
    const paused = state.queue.paused;
    root.querySelectorAll("[data-elapsed]").forEach((el) => {
      if (el.textContent !== text) el.textContent = text;
    });
    root.querySelectorAll('[role="timer"]').forEach((el) => {
      const label = `Elapsed ${text}${paused ? ", paused" : ""}`;
      if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    });
  }

  function focusEl(id) {
    if (!id) return;
    const el = root.querySelector(`[data-testid="${id}"]`);
    if (el && typeof el.focus === "function") el.focus({ preventScroll: true });
  }

  function render(focusId) {
    root.innerHTML = renderApp();
    focusEl(focusId);
  }

  function startQueue() {
    const d = DECKS[state.deckId];
    if (!d || !d.legal) return;
    if (state.mode === "ranked" && state.account !== "signed-in") return;
    state.queue = {
      kind: state.mode,
      elapsed: 0,
      hidden: false,
      paused: false,
      reconnecting: false,
    };
    state.queueError = null;
    state.notice = null;
    render("queue-cancel");
  }

  /* ---------------- events ---------------- */
  root.addEventListener("click", (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const testid = el.getAttribute("data-testid");
    if (action === "noop") {
      event.preventDefault();
      return;
    }
    if (action === "state") {
      const next = el.dataset.state;
      applyState(next);
      render(`demo-state-${next}`);
      return;
    }
    if (action === "theme") {
      theme = theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", theme);
      render(testid);
      return;
    }
    if (action === "demo-toggle") {
      demoOpen = !demoOpen;
      render("proposal-demo");
      return;
    }
    if (action === "demo-close") {
      demoOpen = false;
      render("proposal-demo");
      return;
    }
    if (action === "mode") {
      state.mode = el.dataset.mode;
      state.queueError = null;
      state.notice = null;
      render(testid === "play-casual" ? "mode-casual" : testid);
      return;
    }
    if (action === "signin") {
      state.account = "signed-in";
      state.queueError = null;
      state.notice = null;
      render(state.view === "home" ? "find-match" : null);
      return;
    }
    if (action === "deck-change") {
      state.deckPicker = true;
      state.deckDraft = state.deckId;
      state.inlineNote = null;
      state.notice = null;
      render(`deck-option-${slug(state.deckId)}`);
      return;
    }
    if (action === "deck-pick") {
      state.deckDraft = el.dataset.deck;
      state.inlineNote = null;
      render(testid);
      return;
    }
    if (action === "deck-use") {
      const d = DECKS[state.deckDraft || state.deckId];
      if (!d || !d.legal) return;
      state.deckId = d.id;
      state.deckPicker = false;
      state.deckDraft = null;
      state.notice = null;
      render("find-match");
      return;
    }
    if (action === "deck-cancel") {
      state.deckPicker = false;
      state.deckDraft = null;
      state.inlineNote = null;
      render("deck-change");
      return;
    }
    if (action === "deck-card") {
      state.deckId = el.dataset.deck;
      state.deckHint = false;
      state.notice = null;
      state.inlineNote = null;
      render(testid);
      return;
    }
    if (action === "fix-deck") {
      state.inlineNote = "Open the deck editor to fix this deck.";
      render("fix-deck");
      return;
    }
    if (action === "find-match") {
      startQueue();
      return;
    }
    if (action === "retry-match") {
      startQueue();
      return;
    }
    if (action === "queue-hide") {
      if (!state.queue) return;
      state.queue.hidden = true;
      render("queue-show");
      return;
    }
    if (action === "queue-show") {
      if (!state.queue) return;
      state.queue.hidden = false;
      render("queue-hide");
      return;
    }
    if (action === "queue-cancel") {
      state.queue = null;
      state.queueError = null;
      state.notice = "Search cancelled.";
      render("find-match");
      return;
    }
    if (action === "queue-retry") {
      if (!state.queue) return;
      state.queue.reconnecting = false;
      state.queue.paused = false;
      render(state.queue.hidden ? "queue-show" : "queue-cancel");
      return;
    }
    if (action === "back-home" || action === "leave-room") {
      state.view = "home";
      state.roomReady = false;
      state.inviteCopied = false;
      state.joinError = null;
      state.watchError = null;
      state.inlineNote = null;
      state.notice = null;
      render(state.queue && state.queue.hidden ? "queue-show" : "find-match");
      return;
    }
    if (action === "switch-view") {
      state.view = el.dataset.view;
      state.joinError = null;
      state.watchError = null;
      state.notice = null;
      state.inlineNote = null;
      render("back-home");
      return;
    }
    if (action === "btab") {
      state.bTab = el.dataset.tab;
      render(testid);
      return;
    }
    if (action === "copy-invite") {
      state.inviteCopied = true;
      render("copy-invite");
      return;
    }
    if (action === "room-ready") {
      state.roomReady = true;
      render("room-unready");
      return;
    }
    if (action === "room-unready") {
      state.roomReady = false;
      render("room-ready");
      return;
    }
    if (action === "rematch") {
      state.rematchRequested = true;
      render();
      return;
    }
    if (action === "return-table") {
      state.inlineNote = "Opening the table…";
      render();
      return;
    }
  });

  root.addEventListener("input", (event) => {
    const el = event.target.closest("[data-field]");
    if (!el) return;
    const field = el.dataset.field;
    if (field === "practice") return;
    let value = el.value;
    if (field === "joinCode" || field === "watchCode") {
      const upper = value.toUpperCase();
      if (el.value !== upper) el.value = upper;
      value = upper;
    }
    if (field === "createSeed") {
      const digits = value.replace(/[^0-9]/g, "");
      if (el.value !== digits) el.value = digits;
      value = digits;
    }
    state[field] = value;
  });

  root.addEventListener("change", (event) => {
    const el = event.target.closest("[data-field]");
    if (!el) return;
    if (el.dataset.field === "practice") state.practice = el.checked === true;
  });

  root.addEventListener("submit", (event) => {
    const form = event.target.closest("form[data-form]");
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.form;
    if (kind === "join") {
      const normalized = (state.joinCode || "").trim().toUpperCase();
      state.joinCode = normalized;
      if (!/^[A-Z2-9]{4,16}$/.test(normalized)) {
        state.joinError = "Enter a room code (4–16 uppercase letters and digits).";
        render(state.view === "private" ? "join-code" : "join-code-inline");
        return;
      }
      state.joinError = null;
      state.view = "room";
      state.roomCode = normalized;
      state.roomReady = false;
      state.inviteCopied = false;
      state.inlineNote = null;
      state.notice = null;
      render("copy-invite");
      return;
    }
    if (kind === "create") {
      state.view = "room";
      state.roomCode = "ABCD2345";
      state.roomReady = false;
      state.inviteCopied = false;
      state.inlineNote = null;
      state.notice = null;
      render("copy-invite");
      return;
    }
    if (kind === "watch") {
      const normalized = (state.watchCode || "").trim().toUpperCase();
      state.watchCode = normalized;
      if (!/^[A-Z2-9]{4,16}$/.test(normalized)) {
        state.watchError = "Enter a room code (4–16 uppercase letters and digits).";
        render(state.view === "watch" ? "watch-code" : "watch-code-inline");
        return;
      }
      state.watchError = null;
      state.view = "watch";
      state.watchStatus = `Opening room ${normalized} in read-only mode…`;
      state.inlineNote = null;
      state.notice = null;
      render("watch-room");
    }
  });

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && demoOpen) {
      demoOpen = false;
      render("proposal-demo");
    }
  });

  applyState(initialName);
  render();
  window.setInterval(() => {
    if (!state.queue || state.queue.paused) return;
    state.queue.elapsed += 1;
    updateTimers();
  }, 1000);
})();
