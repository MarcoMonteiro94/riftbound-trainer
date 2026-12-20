#!/usr/bin/env node
// Capture proposal screenshots + text evidence for issue #1015 (cosmetics craft study).
// Run with: node factory/proposals/cosmetics/tools/capture.mjs
// Screenshots are for human review; this script never reads them back.

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { format as prettierFormat } from "prettier";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const proposal = resolve(here, "..");
const mockups = join(proposal, "mockups");
const screenshotsDir = join(proposal, "screenshots");
const evidenceDir = join(proposal, "evidence");
const ariaDir = join(evidenceDir, "aria");

const OPTIONS = ["a", "b", "c"];
const ALL_STATES = [
  "profile-guest",
  "profile-free",
  "profile-premium",
  "playmats",
  "cardbacks",
  "deck-editor",
  "altart-select",
  "altart-no-alt",
  "altart-zoom",
  "altart-reset",
  "reset-loadout",
  "saved",
  "save-error",
  "board-practice",
  "board-online",
  "board-spectator",
];
const BOARD_STATES = new Set(["board-practice", "board-online", "board-spectator"]);
const CARD_NAMES = [
  "Vi - Destructive",
  "Traveling Merchant",
  "Pouty Poro",
  "Legion Rearguard",
  "Gust",
  "Flash",
  "Disintegrate",
  "Firestorm",
  "Mystic Poro",
  "Tibbers",
  "Annie - Fiery",
];

const MATRIX = [
  { viewport: "desktop-1440", width: 1440, height: 900, theme: "dark", states: ALL_STATES },
  {
    viewport: "desktop-1440",
    width: 1440,
    height: 900,
    theme: "light",
    states: [
      "profile-premium",
      "playmats",
      "cardbacks",
      "altart-select",
      "board-practice",
      "board-online",
    ],
  },
  {
    viewport: "mobile-390",
    width: 390,
    height: 844,
    theme: "dark",
    states: [
      "profile-guest",
      "profile-premium",
      "playmats",
      "altart-select",
      "altart-no-alt",
      "altart-reset",
      "board-practice",
      "board-online",
    ],
  },
  {
    viewport: "mobile-390",
    width: 390,
    height: 844,
    theme: "light",
    states: ["profile-premium", "altart-select", "board-practice"],
  },
  {
    viewport: "landscape-844",
    width: 844,
    height: 390,
    theme: "dark",
    states: ["playmats", "board-practice", "board-online"],
  },
];

const urlFor = (option, state, theme, extra = "") =>
  `${pathToFileURL(join(mockups, `option-${option}.html`)).href}?state=${state}&theme=${theme}${extra}`;

async function settle(page) {
  await page.waitForLoadState("load").catch(() => {});
  await page
    .waitForFunction(
      () => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
      null,
      { timeout: 8_000 },
    )
    .catch(() => {});
  await page
    .evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 700))]))
    .catch(() => {});
  await page.waitForTimeout(80);
}

async function auditPage(page, option, state) {
  return page.evaluate(
    ({ currentOption, currentState, cardNames }) => {
      const EPS = 0.75;
      const visible = (el) => {
        if (!(el instanceof Element)) return false;
        const style = getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        )
          return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const rectOf = (el) => {
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.x * 10) / 10,
          y: Math.round(r.y * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        };
      };
      const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
      const scopesFor = (selector) =>
        Array.from(document.querySelectorAll(selector)).filter(visible);
      const allScopes = () =>
        scopesFor(".shell, .drawer, .dialog, .board-screen").filter(
          (el) => !el.closest("[inert]") || el.matches(".board-screen"),
        );

      const root = document.documentElement;
      const scroll = {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: root.scrollWidth,
        scrollHeight: root.scrollHeight,
        bodyScrollWidth: document.body.scrollWidth,
        bodyScrollHeight: document.body.scrollHeight,
        overflowX: root.scrollWidth > window.innerWidth + 1,
        overflowY: root.scrollHeight > window.innerHeight + 1,
        scrollNeededX: Math.max(0, root.scrollWidth - window.innerWidth),
        scrollNeededY: Math.max(0, root.scrollHeight - window.innerHeight),
      };

      // Interactive targets, measured with their real hit area (a checkbox's label is its hit area).
      const targetSelector =
        'button, a[href], input, select, textarea, summary, [role="radio"], [role="tab"]';
      const seenTargets = new Set();
      const targets = [];
      for (const el of document.querySelectorAll(targetSelector)) {
        if (seenTargets.has(el)) continue;
        seenTargets.add(el);
        if (!visible(el)) continue;
        if (el.closest("[inert]")) continue;
        if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") continue;
        let hit = el;
        const type = el.getAttribute("type") || "";
        if (el.tagName === "INPUT" && (type === "checkbox" || type === "radio")) {
          hit = el.closest("label") || el;
        }
        const rect = rectOf(hit);
        targets.push({
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute("data-testid") || "",
          label:
            el.getAttribute("aria-label") ||
            el.getAttribute("data-testid") ||
            textOf(el).slice(0, 48) ||
            el.getAttribute("placeholder") ||
            "",
          rect,
        });
      }
      const smallTargets = targets.filter(
        (t) => t.rect.width < 44 - EPS || t.rect.height < 44 - EPS,
      );

      // Text clipping inside active app surfaces.
      const clipped = [];
      for (const el of document.querySelectorAll(".shell *, .drawer *, .dialog *")) {
        if (!visible(el)) continue;
        if (el.closest("[inert]")) continue;
        if (el.closest("svg")) continue;
        const ownText = Array.from(el.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent || "")
          .join("")
          .trim();
        if (!ownText) continue;
        const style = getComputedStyle(el);
        const clipX =
          (style.overflowX === "hidden" || style.overflowX === "clip") &&
          el.scrollWidth > el.clientWidth + 2;
        const clipY =
          (style.overflowY === "hidden" || style.overflowY === "clip") &&
          el.scrollHeight > el.clientHeight + 2;
        if (clipX || clipY) {
          clipped.push({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === "string" ? el.className : "",
            text: ownText.slice(0, 80),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          });
        }
      }

      // Anything extending horizontally outside the viewport.
      const outOfBoundsX = [];
      for (const el of document.querySelectorAll(
        ".shell *, .drawer *, .dialog *, .board-screen *",
      )) {
        if (!visible(el)) continue;
        if (el.closest("[inert]")) continue;
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.right > window.innerWidth + 1) {
          outOfBoundsX.push({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === "string" ? el.className : "",
            text: textOf(el).slice(0, 60),
            left: Math.round(r.left * 10) / 10,
            right: Math.round(r.right * 10) / 10,
          });
        }
      }

      // WCAG contrast on every visible text node (and input placeholder).
      const parseColor = (str) => {
        if (!str) return null;
        let match = str.match(/^rgba?\(([^)]+)\)$/);
        if (match) {
          const parts = match[1]
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
            return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
          }
        }
        match = str.match(/^color\(srgb\s+([^)]+)\)$/);
        if (match) {
          const parts = match[1]
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
            return {
              r: parts[0] * 255,
              g: parts[1] * 255,
              b: parts[2] * 255,
              a: parts.length > 3 ? parts[3] : 1,
            };
          }
        }
        return null;
      };
      const composite = (over, under) => {
        const alpha = Math.max(0, Math.min(1, over.a));
        return {
          r: over.r * alpha + under.r * (1 - alpha),
          g: over.g * alpha + under.g * (1 - alpha),
          b: over.b * alpha + under.b * (1 - alpha),
          a: 1,
        };
      };
      const backgroundOf = (el) => {
        const layers = [];
        let node = el;
        while (node && node instanceof Element) {
          const style = getComputedStyle(node);
          const bg = parseColor(style.backgroundColor);
          if (bg && bg.a > 0) layers.push(bg);
          if (bg && bg.a >= 0.999) break;
          node = node.parentElement;
        }
        const fallback =
          document.documentElement.getAttribute("data-theme") === "light"
            ? { r: 245, g: 241, b: 232, a: 1 }
            : { r: 15, g: 23, b: 28, a: 1 };
        let result = fallback;
        for (let index = layers.length - 1; index >= 0; index -= 1) {
          result = composite(layers[index], result);
        }
        return result;
      };
      const luminance = (c) => {
        const channel = (value) => {
          const v = value / 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
      };
      const ratio = (a, b) => {
        const l1 = luminance(a);
        const l2 = luminance(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const contrastChecked = [];
      const seenContrast = new Set();
      for (const container of allScopes()) {
        for (const el of [container, ...container.querySelectorAll("*")]) {
          if (!visible(el) || seenContrast.has(el)) continue;
          seenContrast.add(el);
          if (el.closest("script, style, svg")) continue;
          if (el.closest("[inert]") || el.closest("[disabled], [aria-disabled='true']")) continue;
          if (el.getAttribute("aria-hidden") === "true") continue;
          if (el.closest(".demo-panel")) continue;
          const ownText = Array.from(el.childNodes)
            .filter((node) => node.nodeType === Node.TEXT_NODE)
            .map((node) => node.textContent || "")
            .join("")
            .trim();
          if (!ownText) continue;
          const style = getComputedStyle(el);
          const fg = parseColor(style.color);
          if (!fg) continue;
          const bg = backgroundOf(el);
          const composedFg = fg.a < 1 ? composite(fg, bg) : fg;
          const cr = Math.round(ratio(composedFg, bg) * 100) / 100;
          const size = parseFloat(style.fontSize) || 14;
          const weight = Number(style.fontWeight) || 400;
          const large = size >= 18 || (size >= 14 && weight >= 700);
          const required = large ? 3 : 4.5;
          contrastChecked.push({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === "string" ? el.className : "",
            text: ownText.slice(0, 80),
            color: style.color,
            background: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            ratio: cr,
            required,
            passes: cr >= required - 0.01,
            kind: "text",
          });
        }
      }
      const contrastFailures = contrastChecked.filter((item) => !item.passes);

      // Probes for every data-testid on the page.
      const probes = {};
      for (const el of document.querySelectorAll("[data-testid]")) {
        const id = el.getAttribute("data-testid");
        const vis = visible(el);
        if (!probes[id]) probes[id] = { count: 0, visible: false };
        if (!vis) continue;
        probes[id].count += 1;
        probes[id].visible = true;
        probes[id].tag = el.tagName.toLowerCase();
        probes[id].text = textOf(el).slice(0, 200);
        probes[id].role = el.getAttribute("role");
        probes[id].ariaLive = el.getAttribute("aria-live");
        probes[id].ariaLabel = el.getAttribute("aria-label");
        probes[id].ariaChecked = el.getAttribute("aria-checked");
        probes[id].ariaSelected = el.getAttribute("aria-selected");
        probes[id].ariaModal = el.getAttribute("aria-modal");
        probes[id].disabled = el.hasAttribute("disabled");
        probes[id].dataAccount = el.getAttribute("data-account");
        probes[id].dataPlaymat = el.getAttribute("data-playmat");
        probes[id].dataCardback = el.getAttribute("data-cardback");
        probes[id].dataMode = el.getAttribute("data-mode");
        probes[id].dataSelected = el.getAttribute("data-selected");
        probes[id].className = typeof el.className === "string" ? el.className : "";
        const style = getComputedStyle(el);
        probes[id].backgroundImage = style.backgroundImage;
      }
      const duplicateTestIds = Object.entries(probes)
        .filter(([, probe]) => probe.count > 1)
        .map(([id, probe]) => `${id}×${probe.count}`);

      const liveRegions = Array.from(
        document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="timer"]'),
      )
        .filter(visible)
        .filter((el) => !el.closest("[inert]"))
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute("data-testid") || "",
          role: el.getAttribute("role"),
          ariaLive: el.getAttribute("aria-live"),
          text: textOf(el).slice(0, 160),
        }));

      const h1 = Array.from(document.querySelectorAll("h1"))
        .filter(visible)
        .map((el) => textOf(el));
      const mainCount = document.querySelectorAll("main").length;
      const primaryButtons = Array.from(document.querySelectorAll(".btn-primary:not(:disabled)"))
        .filter(visible)
        .filter((el) => !el.closest("[inert]"))
        .map((el) => el.getAttribute("data-testid") || textOf(el).slice(0, 40));

      const bodyText = (document.body.innerText || "").replace(/\s+/g, " ").trim();

      // Hidden card back: no identity leak and texture only.
      const hiddenNodes = Array.from(
        document.querySelectorAll("[data-hidden-card], [data-hidden-hand]"),
      ).filter(visible);
      const hiddenLeaks = hiddenNodes
        .map((el) => ({
          ariaLabel: el.getAttribute("aria-label") || "",
          text: textOf(el),
        }))
        .filter((item) => {
          const haystack = `${item.ariaLabel} ${item.text}`;
          return cardNames.some((name) => haystack.includes(name));
        });
      const hiddenCards = Array.from(document.querySelectorAll("[data-hidden-card]"))
        .filter(visible)
        .map((el) => {
          const style = getComputedStyle(el);
          return {
            tag: el.tagName.toLowerCase(),
            testid: el.getAttribute("data-testid") || "",
            ariaLabel: el.getAttribute("aria-label") || "",
            text: textOf(el),
            role: el.getAttribute("role"),
            dataCardback: el.getAttribute("data-cardback") || "",
            backgroundImage: style.backgroundImage,
          };
        });

      // Board fit: every key zone inside the viewport, no clipping.
      const fit = {};
      if (document.querySelector(".board-screen")) {
        const ids = [
          "board-stage",
          "board-canvas",
          "opponent-side",
          "battlefields",
          "your-side",
          "your-hand",
          "match-panel",
          "mobile-rail",
          "board-tools-mobile",
          "mobile-turn",
        ];
        for (const id of ids) {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el || !visible(el)) continue;
          const r = rectOf(el);
          fit[id] = {
            ...r,
            within:
              r.x >= -0.5 &&
              r.y >= -0.5 &&
              r.x + r.width <= window.innerWidth + 0.5 &&
              r.y + r.height <= window.innerHeight + 0.5,
          };
        }
      }

      return {
        option: currentOption,
        state: currentState,
        scroll,
        targetsCount: targets.length,
        smallTargets,
        clipped,
        outOfBoundsX,
        contrast: {
          checked: contrastChecked.length,
          min: contrastChecked.length
            ? Math.min(...contrastChecked.map((item) => item.ratio))
            : null,
          failures: contrastFailures,
        },
        probes,
        duplicateTestIds,
        liveRegions,
        h1,
        mainCount,
        primaryButtons,
        hiddenCards,
        hiddenLeaks,
        fit,
        bodyText: bodyText.slice(0, 3200),
      };
    },
    { currentOption: option, currentState: state, cardNames: CARD_NAMES },
  );
}

function checkState(entry, option, viewport, theme) {
  const problems = [];
  const {
    state,
    probes,
    bodyText,
    h1,
    mainCount,
    errors,
    primaryButtons,
    hiddenCards,
    hiddenLeaks,
    fit,
  } = entry;
  const probe = (id) => probes[id] || { visible: false, count: 0 };
  const has = (id) => probe(id).visible === true;
  const text = (id) => probe(id).text || "";
  const expect = (condition, label) => {
    if (!condition) problems.push(label);
  };
  const prefix = `[${option} ${viewport} ${theme} ${state}]`;
  const add = (label) => `${prefix} ${label}`;

  expect(h1.length === 1, add(`expected one h1, got ${h1.length} (${h1.join(" | ")})`));
  expect(mainCount === 1, add(`expected one main landmark, got ${mainCount}`));
  expect(
    primaryButtons.length <= 1,
    add(`more than one gold primary button (${primaryButtons.join(", ")})`),
  );
  expect(!has("proposal-demo"), add("demo review controls visible in captured page"));
  expect(errors.length === 0, add(`page errors: ${errors.join(" | ")}`));
  expect(
    entry.smallTargets.length === 0,
    add(`small targets: ${JSON.stringify(entry.smallTargets)}`),
  );
  expect(entry.clipped.length === 0, add(`clipped text: ${JSON.stringify(entry.clipped)}`));
  expect(
    entry.outOfBoundsX.length === 0,
    add(`out of bounds X: ${JSON.stringify(entry.outOfBoundsX)}`),
  );
  expect(
    entry.contrast.failures.length === 0,
    add(`contrast: ${JSON.stringify(entry.contrast.failures)}`),
  );
  expect(
    entry.duplicateTestIds.length === 0,
    add(`duplicate testids: ${entry.duplicateTestIds.join(", ")}`),
  );
  expect(
    !entry.scroll.overflowX,
    add(`horizontal overflow (${entry.scroll.scrollWidth} > ${entry.scroll.innerWidth})`),
  );

  if (
    option === "c" &&
    ["playmats", "cardbacks", "altart-select", "altart-no-alt", "save-error"].includes(state)
  ) {
    expect(has("cosmetics-drawer"), add("option C drawer missing"));
    expect(probe("cosmetics-drawer").role === "dialog", add("drawer role not dialog"));
  }
  if (["altart-zoom", "altart-reset", "reset-loadout"].includes(state)) {
    expect(has("dialog"), add("modal dialog missing"));
    expect(probe("dialog").role === "dialog", add("modal role not dialog"));
    expect(probe("dialog").ariaModal === "true", add("modal aria-modal missing"));
  }

  if (state === "profile-guest") {
    expect(has("cosmetics-locked"), add("locked notice missing"));
    expect(has("premium-cta"), add("premium CTA missing"));
    expect(text("premium-cta") === "Sign in", add(`guest CTA label (${text("premium-cta")})`));
    expect(has("locked-previews"), add("locked previews missing"));
    expect(probe("account-chip").dataAccount === "guest", add("guest account chip"));
    expect(!has("playmat-picker"), add("picker should be hidden"));
    expect(!has("save-selection"), add("save hidden"));
  }
  if (state === "profile-free") {
    expect(has("cosmetics-locked"), add("locked notice missing"));
    expect(text("premium-cta") === "Get Premium", add(`free CTA label (${text("premium-cta")})`));
    expect(probe("account-chip").dataAccount === "free", add("free account chip"));
  }
  if (state === "profile-premium") {
    expect(has("cosmetics-summary"), add("summary missing"));
    expect(has("change-playmat"), add("change-playmat missing"));
    expect(has("change-cardback"), add("change-cardback missing"));
    expect(has("open-deck-art"), add("open-deck-art missing"));
    expect(has("mini-board-preview"), add("mini board preview missing"));
    expect(probe("account-chip").dataAccount === "premium", add("premium account chip"));
    expect(!has("saved-status"), add("saved status should be hidden"));
    expect(!has("cosmetics-locked"), add("locked notice should be hidden"));
  }
  if (state === "saved") {
    expect(has("saved-status"), add("saved-status missing"));
    expect(/saved/i.test(text("saved-status")), add(`saved-status copy (${text("saved-status")})`));
    expect(has("cosmetics-summary"), add("summary missing in saved"));
    expect(!has("save-error"), add("save-error should be hidden"));
  }
  if (state === "save-error") {
    expect(has("save-error"), add("save-error alert missing"));
    expect(probe("save-error").role === "alert", add("save-error role"));
    expect(has("playmat-picker"), add("picker missing in save-error"));
    if (option === "b") {
      expect(has("save-deck"), add("save-deck missing"));
    } else {
      expect(
        /Try again/i.test(text("save-selection")),
        add(`save button label (${text("save-selection")})`),
      );
    }
  }
  if (state === "playmats") {
    expect(has("playmat-picker"), add("playmat picker missing"));
    expect(has("playmat-option-playmat-calm"), add("calm option missing"));
    expect(probe("playmat-option-playmat-calm").ariaChecked === "true", add("calm not selected"));
    expect(has("picker-preview"), add("picker preview missing"));
    expect(has("reset-default"), add("reset-default missing"));
    if (option === "b") {
      expect(has("save-deck"), add("save-deck missing"));
    } else {
      expect(has("save-selection"), add("save-selection missing"));
      expect(
        text("save-selection").includes("Save changes"),
        add(`save label (${text("save-selection")})`),
      );
    }
  }
  if (state === "cardbacks") {
    expect(has("cardback-picker"), add("cardback picker missing"));
    expect(probe("cardback-option-cardback-mind").ariaChecked === "true", add("mind not selected"));
    expect(has("picker-preview"), add("picker preview missing"));
    expect(has(option === "b" ? "save-deck" : "save-selection"), add("save control missing"));
  }
  if (state === "deck-editor") {
    expect(has("deck-contents"), add("deck contents missing"));
    expect(has("deck-row-vi"), add("Vi row missing"));
    expect(has("art-button-vi"), add("Vi Art button missing"));
    expect(!has("art-panel"), add("art panel should be closed"));
    expect(has("deck-art-summary"), add("deck art summary missing"));
    expect(has("save-deck"), add("save-deck missing"));
    expect(
      text("alt-art-count").includes("alternate art"),
      add(`alt art badge (${text("alt-art-count")})`),
    );
  }
  if (state === "altart-select") {
    expect(has("art-panel"), add("art panel missing"));
    expect(probe("art-option-pr-036a").ariaChecked === "true", add("alt print not selected"));
    expect(probe("art-option-ogn-036").ariaChecked === "false", add("default print selected"));
    expect(has("art-preview"), add("art preview missing"));
    expect(
      /pr__036a/.test(probe("art-preview-card").backgroundImage),
      add(`preview art (${probe("art-preview-card").backgroundImage})`),
    );
    expect(has("open-zoom"), add("open-zoom missing"));
    expect(has("reset-art"), add("reset-art missing"));
    if (option !== "c") {
      expect(
        has("deck-row-vi") && probe("deck-row-vi").dataSelected === "true",
        add("selected deck row missing"),
      );
    }
  }
  if (state === "altart-no-alt") {
    expect(has("art-panel"), add("art panel missing"));
    expect(has("no-alt-note"), add("no-alt note missing"));
    expect(!has("art-option-ogn-036"), add("art options should be hidden for no-alt card"));
    expect(/No alternate art/i.test(text("no-alt-note")), add("no-alt copy missing"));
  }
  if (state === "altart-zoom") {
    expect(has("zoom-card-default") && has("zoom-card-alt"), add("zoom cards missing"));
    expect(has("zoom-in") && has("zoom-out"), add("zoom controls missing"));
    expect(has("zoom-level"), add("zoom level missing"));
    expect(text("zoom-level") === "100%", add(`zoom level text (${text("zoom-level")})`));
    expect(has("use-alt-art"), add("use-alt-art missing"));
    expect(has("close-zoom"), add("close-zoom missing"));
  }
  if (state === "altart-reset") {
    expect(has("confirm-alt-reset"), add("confirm-alt-reset missing"));
    expect(has("close-dialog"), add("cancel missing"));
    expect(/Reset alternate arts/i.test(text("dialog")), add("dialog title missing"));
  }
  if (state === "reset-loadout") {
    expect(has("confirm-loadout-reset"), add("confirm-loadout-reset missing"));
    expect(has("close-dialog"), add("cancel missing"));
    expect(/Archive Gold/.test(text("dialog")), add("reset dialog copy missing"));
  }
  if (state === "board-practice" || state === "board-online" || state === "board-spectator") {
    const mode = state.replace("board-", "");
    expect(
      probe("match-board").dataMode === mode,
      add(`board mode (${probe("match-board").dataMode})`),
    );
    expect(
      entry.scroll.scrollNeededY === 0,
      add(`board vertical scroll needed ${entry.scroll.scrollNeededY}px`),
    );
    expect(
      entry.scroll.scrollNeededX === 0,
      add(`board horizontal scroll needed ${entry.scroll.scrollNeededX}px`),
    );
    const expected = {
      practice: {
        yourPlaymat: "playmat-fury",
        oppPlaymat: "playmat-archive-gold",
        yourBack: "cardback-chaos",
        oppBack: "cardback-archive-gold",
      },
      online: {
        yourPlaymat: "playmat-fury",
        oppPlaymat: "playmat-calm",
        yourBack: "cardback-chaos",
        oppBack: "cardback-mind",
      },
      spectator: {
        yourPlaymat: "playmat-fury",
        oppPlaymat: "playmat-calm",
        yourBack: "cardback-chaos",
        oppBack: "cardback-mind",
      },
    }[mode];
    expect(
      probe("your-playmat").dataPlaymat === expected.yourPlaymat,
      add(`your playmat (${probe("your-playmat").dataPlaymat})`),
    );
    expect(
      probe("opponent-playmat").dataPlaymat === expected.oppPlaymat,
      add(`opponent playmat (${probe("opponent-playmat").dataPlaymat})`),
    );
    expect(
      probe("your-playmat").backgroundImage.includes(expected.yourPlaymat),
      add(`your playmat texture (${probe("your-playmat").backgroundImage})`),
    );
    expect(
      probe("opponent-playmat").backgroundImage.includes(expected.oppPlaymat),
      add(`opponent playmat texture (${probe("opponent-playmat").backgroundImage})`),
    );
    expect(
      probe("your-deck-back").dataCardback === expected.yourBack,
      add(`your deck back (${probe("your-deck-back").dataCardback})`),
    );
    expect(
      probe("your-deck-back").backgroundImage.includes(`${expected.yourBack}.svg`),
      add(`your deck back texture (${probe("your-deck-back").backgroundImage})`),
    );
    expect(
      probe("opponent-deck-back").dataCardback === expected.oppBack,
      add(`opponent deck back (${probe("opponent-deck-back").dataCardback})`),
    );
    expect(
      probe("opponent-deck-back").backgroundImage.includes(`${expected.oppBack}.svg`),
      add(`opponent deck back texture (${probe("opponent-deck-back").backgroundImage})`),
    );
    expect(hiddenCards.length > 0, add("no hidden card backs found"));
    expect(hiddenLeaks.length === 0, add(`hidden card leak: ${JSON.stringify(hiddenLeaks)}`));
    const hiddenOpp = hiddenCards.filter((card) => card.dataCardback === expected.oppBack);
    expect(hiddenOpp.length > 0, add("opponent hidden cards missing opponent back"));
    expect(
      hiddenOpp.every((card) => card.backgroundImage.includes(`${expected.oppBack}.svg`)),
      add("hidden opponent back texture mismatch"),
    );
    if (mode === "spectator") {
      expect(has("your-hand"), add("spectator open hand missing"));
      expect(has("opponent-hand"), add("spectator Player 2 open hand missing"));
      expect(
        primaryButtons.length === 0,
        add(`spectator should have no primary (${primaryButtons.join(", ")})`),
      );
      expect(
        hiddenCards.every((card) => card.ariaLabel === "Facedown card"),
        add("spectator should not show hidden hand backs (open-hand watch #929)"),
      );
      expect(/Watching/i.test(bodyText), add("spectator copy missing"));
      expect(
        /Player 1/.test(bodyText) && /Player 2/.test(bodyText),
        add("spectator neutral names missing"),
      );
    } else {
      expect(has("your-hand"), add("your hand missing"));
      expect(
        primaryButtons.length === 1,
        add(`expected one primary on board (${primaryButtons.join(", ")})`),
      );
      const primary = primaryButtons[0] || "";
      expect(primary === "end-turn" || primary === "mobile-end-turn", add(`primary (${primary})`));
    }
    expect(mode !== "online" || /Bia/.test(bodyText), add("online opponent name missing"));
    expect(Object.keys(fit).length >= 3, add("board fit probes missing"));
    const out = Object.entries(fit).filter(([, rect]) => !rect.within);
    expect(out.length === 0, add(`board zones outside viewport: ${JSON.stringify(out)}`));
    expect(!has("your-hand") || fit["your-hand"], add("your hand not measured"));
  }
  return problems;
}

/* ---------------- interactions ---------------- */
async function verifyInteractions(browser) {
  const results = {};
  const allProblems = [];
  const allErrors = [];
  for (const option of OPTIONS) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    const problems = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const base = pathToFileURL(join(mockups, `option-${option}.html`)).href;
    const goto = async (state) => {
      await page.goto(`${base}?state=${state}&capture=1`, { waitUntil: "load" });
      await page.waitForTimeout(40);
    };
    const probe = (id) =>
      page.evaluate((testid) => {
        const el = document.querySelector(`[data-testid="${testid}"]`);
        if (!el) return null;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200),
          ariaLabel: el.getAttribute("aria-label"),
          ariaChecked: el.getAttribute("aria-checked"),
          role: el.getAttribute("role"),
          dataPlaymat: el.getAttribute("data-playmat"),
          dataCardback: el.getAttribute("data-cardback"),
          backgroundImage: style.backgroundImage,
          visible: style.display !== "none" && rect.width > 0 && rect.height > 0,
          disabled: el.hasAttribute("disabled"),
        };
      }, id);
    const has = async (id) => {
      const value = await probe(id);
      return value ? value.visible : false;
    };
    const text = async (id) => {
      const value = await probe(id);
      return value ? value.text : "";
    };
    const expect = (condition, label) => {
      if (!condition) problems.push(`[${option}] ${label}`);
    };
    const click = async (id) => {
      await page.getByTestId(id).click();
      await page.waitForTimeout(40);
    };
    // Demo controls visible without capture=1.
    await page.goto(`${base}?state=profile-premium`, { waitUntil: "load" });
    await page.waitForTimeout(60);
    expect(await page.getByTestId("proposal-demo").isVisible(), "demo fab not visible");
    await click("proposal-demo");
    expect(await has("demo-panel"), "demo panel did not open");
    expect(
      (await page.locator('[data-testid^="demo-state-"]').count()) === ALL_STATES.length,
      "demo state count",
    );
    await click("demo-state-playmats");
    expect(await has("playmat-picker"), "demo state did not switch to playmats");
    await click("demo-theme");
    expect(
      (await page.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "light",
      "demo theme did not switch",
    );
    await click("demo-close");
    expect(!(await has("demo-panel")), "demo panel did not close");

    // Locked account states.
    await goto("profile-free");
    expect(await has("premium-cta"), "free: premium CTA missing");
    await click("premium-cta");
    expect(await has("premium-info"), "free: premium info did not appear");
    expect((await probe("premium-info"))?.role === "status", "free: premium info role");
    await goto("profile-guest");
    expect(await has("cosmetics-locked"), "guest: locked notice missing");
    expect((await text("premium-cta")) === "Sign in", "guest: CTA label");

    // Playmat and card back pickers.
    await goto("profile-premium");
    expect(await has("mini-board-preview"), "profile: mini board preview missing");
    await click("change-playmat");
    expect(await has("playmat-picker"), "playmat picker did not open");
    expect(
      (await probe("playmat-option-playmat-calm"))?.ariaChecked === "true",
      "playmat: calm not selected",
    );
    await click("playmat-option-playmat-order");
    expect(
      (await probe("playmat-option-playmat-order"))?.ariaChecked === "true",
      "playmat: order not selected",
    );
    expect(
      ((await probe("picker-preview"))?.backgroundImage || "").includes("playmat-order.svg"),
      "playmat: preview did not update",
    );
    await click("reset-default");
    expect(
      (await probe("playmat-option-playmat-archive-gold"))?.ariaChecked === "true",
      "playmat: reset to default did not select Archive Gold",
    );
    await click("playmat-option-playmat-order");
    await click(option === "b" ? "save-deck" : "save-selection");
    if (option === "b") {
      expect(await has("deck-status"), "playmat: deck saved status missing");
      expect(
        (await text("picker-selected-name")).includes("Order Ledger"),
        "playmat: selection not saved",
      );
    } else {
      expect(await has("saved-status"), "playmat: no saved feedback");
      expect(
        (await text("tile-playmat")).includes("Order Ledger"),
        "playmat: saved tile did not update",
      );
    }

    await goto("profile-premium");
    await click("change-cardback");
    expect(await has("cardback-picker"), "cardback picker did not open");
    await click("cardback-option-cardback-order");
    const bigBack = await page
      .locator('[data-testid="picker-preview"] .big-back')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bigBack.includes("cardback-order.svg"), "cardback: preview did not update");
    await click(option === "b" ? "save-deck" : "save-selection");
    if (option === "b") {
      expect(await has("deck-status"), "cardback: deck saved status missing");
      expect(
        (await text("picker-selected-name")).includes("Order Ledger"),
        "cardback: selection not saved",
      );
    } else {
      expect(await has("saved-status"), "cardback: no saved feedback");
      expect(
        (await text("tile-cardback")).includes("Order Ledger"),
        "cardback: saved tile did not update",
      );
    }

    // Save error retry keeps the selection.
    await goto("save-error");
    expect(await has("save-error"), "save-error: alert missing");
    if (option === "b") {
      await click("save-deck");
      expect(!(await has("save-error")), "save-error: alert still visible after retry");
      expect(await has("deck-status"), "save-error: deck status missing after retry");
    } else {
      expect((await text("save-selection")).includes("Try again"), "save-error: retry label");
      await click("save-selection");
      expect(await has("saved-status"), "save-error: retry did not succeed");
      expect(!(await has("save-error")), "save-error: alert still visible");
    }

    // Reset cosmetics dialog.
    await goto("profile-premium");
    await click("reset-cosmetics");
    expect(await has("dialog"), "reset cosmetics: dialog missing");
    await click("close-dialog");
    expect(!(await has("dialog")), "reset cosmetics: cancel did not close dialog");
    await click("reset-cosmetics");
    await click("confirm-loadout-reset");
    expect(
      (await text("saved-status")).includes("reset to defaults"),
      "reset cosmetics: status missing",
    );
    expect(
      (await text("tile-playmat")).includes("Archive Gold"),
      "reset cosmetics: playmat not reset",
    );
    expect(
      (await text("tile-cardback")).includes("Archive Gold"),
      "reset cosmetics: cardback not reset",
    );

    // Deck editor and alt art.
    await goto("deck-editor");
    expect(await has("deck-art-summary"), "deck: art summary missing");
    expect(
      (await text("deck-row-vi")).includes("Alternate art"),
      "deck: Vi alternate art chip missing",
    );
    await click("art-button-vi");
    expect(await has("art-panel"), "alt art: panel did not open");
    expect(
      (await probe("art-option-pr-036a"))?.ariaChecked === "true",
      "alt art: alt not selected",
    );
    await click("art-option-ogn-036");
    expect(
      (await probe("art-option-ogn-036"))?.ariaChecked === "true",
      "alt art: default not selected",
    );
    expect(
      ((await probe("art-preview-card"))?.backgroundImage || "").includes("ogn__036"),
      "alt art: preview did not switch to default",
    );
    await click("open-zoom");
    expect(await has("dialog"), "zoom: dialog missing");
    expect((await text("zoom-level")) === "100%", "zoom: initial level");
    await click("zoom-in");
    expect((await text("zoom-level")) === "115%", "zoom: level did not increase");
    await click("zoom-out");
    expect((await text("zoom-level")) === "100%", "zoom: level did not decrease");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(40);
    expect(!(await has("dialog")), "zoom: Escape did not close dialog");
    expect(await has("art-panel"), "zoom: art panel lost after closing dialog");
    await click("art-option-pr-036a");
    await click("save-deck");
    if (option === "c") {
      expect(await has("deck-status"), "deck: save status missing");
      expect((await text("deck-status")).includes("Deck saved"), "deck: save status copy");
    } else {
      expect(
        (await text("deck-row-vi")).includes("Alternate art"),
        "deck: alt art not saved to row",
      );
      expect((await text("deck-status")).includes("Deck saved"), "deck: save status missing");
    }
    await click("open-zoom");
    await click("use-alt-art");
    expect(!(await has("dialog")), "zoom: use-alt-art did not close dialog");
    expect(
      (await text("deck-status")).includes("Alternate art saved"),
      "zoom: status after use-alt-art",
    );
    await click("open-zoom");
    await click("close-dialog");
    expect(!(await has("dialog")), "zoom: close button did not close dialog");
    await click("close-art");
    expect(!(await has("art-panel")), "alt art: did not close");
    await click("art-button-merchant");
    expect(await has("no-alt-note"), "alt art: no-alt note missing");
    expect(!(await has("art-option-ogn-036")), "alt art: options visible for no-alt card");
    await click((await has("done-art")) ? "done-art" : "close-art");
    expect(!(await has("art-panel")), "alt art: no-alt panel did not close");

    // Reset alt arts dialog.
    await goto("altart-reset");
    expect(await has("dialog"), "alt reset: dialog missing");
    await click("confirm-alt-reset");
    expect(!(await has("dialog")), "alt reset: dialog did not close");
    expect((await text("deck-row-vi")).includes("Default printing"), "alt reset: row not reset");
    expect(!(await has("alt-art-count")), "alt reset: count badge still visible");
    expect((await text("deck-status")).includes("Alt arts reset"), "alt reset: status missing");

    // Keyboard focus ring on the first control.
    await goto("profile-premium");
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        dataTestId: el.getAttribute("data-testid"),
      };
    });
    expect(
      focus !== null && focus.outlineStyle !== "none" && focus.outlineWidth !== "0px",
      `focus ring missing: ${JSON.stringify(focus)}`,
    );
    expect(focus !== null && focus.tag !== "body", "Tab did not move focus");

    results[option] = { problems, errors };
    allProblems.push(...problems);
    if (errors.length) allErrors.push(`${option}: ${errors.join(" | ")}`);
    await context.close();
  }
  return { results, problems: allProblems, errors: allErrors };
}

async function verifyReducedMotion(browser) {
  const out = {};
  const problems = [];
  for (const option of OPTIONS) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(urlFor(option, "playmats", "dark", "&capture=1"), { waitUntil: "load" });
    await page.waitForTimeout(40);
    const moving = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll("*")) {
        const style = getComputedStyle(el);
        const anim = style.animationName;
        const dur = style.animationDuration;
        if (anim && anim !== "none" && dur !== "0s") bad.push(`${el.tagName}:${anim}:${dur}`);
        if (style.transitionDuration && style.transitionDuration !== "0s") {
          bad.push(`${el.tagName}:transition:${style.transitionDuration}`);
        }
      }
      return bad;
    });
    if (moving.length)
      problems.push(`[${option}] motion not disabled: ${moving.slice(0, 5).join(", ")}`);
    out[option] = { movingElements: moving, errors };
    await context.close();
  }
  return { results: out, problems, errors: [] };
}

/* ---------------- capture ---------------- */
const browser = await chromium.launch();
await mkdir(evidenceDir, { recursive: true });
await mkdir(ariaDir, { recursive: true });
const audit = {
  issue: 1015,
  generatedBy: "factory/proposals/cosmetics/tools/capture.mjs",
  viewportMatrix: MATRIX.map(({ viewport, width, height, theme, states }) => ({
    viewport,
    width,
    height,
    theme,
    states: states.length,
  })),
  screenshots: [],
  pages: [],
  interactions: null,
  reducedMotion: null,
  problems: [],
};
const summaryProblems = [];
try {
  for (const option of OPTIONS) {
    const optionShots = join(screenshotsDir, `option-${option}`);
    await mkdir(optionShots, { recursive: true });
    for (const entry of MATRIX) {
      for (const state of entry.states) {
        const context = await browser.newContext({
          viewport: { width: entry.width, height: entry.height },
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.goto(urlFor(option, state, entry.theme, "&capture=1"), { waitUntil: "load" });
        await settle(page);
        const measured = await auditPage(page, option, state);
        measured.errors = errors;
        const relative = `screenshots/option-${option}/${entry.viewport}-${entry.theme}-${state}.png`;
        await page.screenshot({ path: join(proposal, relative), animations: "disabled" });
        const ariaRel = `evidence/aria/option-${option}-${entry.viewport}-${entry.theme}-${state}.txt`;
        await writeFile(join(proposal, ariaRel), await page.locator("body").ariaSnapshot(), "utf8");
        const problems = checkState(measured, option, entry.viewport, entry.theme);
        audit.pages.push({
          option,
          viewport: entry.viewport,
          theme: entry.theme,
          state,
          ...measured,
          aria: ariaRel,
          screenshot: relative,
        });
        audit.screenshots.push({
          option,
          viewport: entry.viewport,
          theme: entry.theme,
          state,
          file: relative,
          aria: ariaRel,
          problems,
        });
        summaryProblems.push(...problems);
        await context.close();
      }
    }
  }
  audit.interactions = await verifyInteractions(browser);
  summaryProblems.push(...audit.interactions.problems);
  audit.reducedMotion = await verifyReducedMotion(browser);
  summaryProblems.push(...audit.reducedMotion.problems);
} finally {
  await browser.close();
}

audit.problems = summaryProblems;
const summary = {
  issue: 1015,
  options: OPTIONS,
  states: ALL_STATES,
  screenshots: audit.screenshots.length,
  pagesAudited: audit.pages.length,
  problems: summaryProblems,
  perOption: Object.fromEntries(
    OPTIONS.map((option) => {
      const pages = audit.pages.filter((page) => page.option === option);
      const optionProblems = audit.screenshots
        .filter((shot) => shot.option === option)
        .flatMap((shot) => shot.problems);
      return [
        option,
        {
          pages: pages.length,
          screenshots: audit.screenshots.filter((shot) => shot.option === option).length,
          states: [...new Set(pages.map((page) => page.state))],
          problems: optionProblems.length,
          smallTargets: pages.reduce((total, page) => total + page.smallTargets.length, 0),
          clippedText: pages.reduce((total, page) => total + page.clipped.length, 0),
          outOfBoundsX: pages.reduce((total, page) => total + page.outOfBoundsX.length, 0),
          contrastFailures: pages.reduce((total, page) => total + page.contrast.failures.length, 0),
          minContrast: Math.min(...pages.map((page) => page.contrast.min ?? Infinity)),
          maxBoardScroll: Math.max(
            0,
            ...pages
              .filter((page) => BOARD_STATES.has(page.state))
              .map((page) => page.scroll.scrollNeededY),
          ),
          pageErrors: pages.reduce((total, page) => total + page.errors.length, 0),
        },
      ];
    }),
  ),
  interactions: audit.interactions.results,
  interactionProblems: audit.interactions.problems,
  reducedMotionProblems: audit.reducedMotion.problems,
};

await writeFile(
  join(evidenceDir, "audit.json"),
  await prettierFormat(JSON.stringify(audit, null, 2), { parser: "json" }),
  "utf8",
);
await writeFile(
  join(evidenceDir, "summary.json"),
  await prettierFormat(JSON.stringify(summary, null, 2), { parser: "json" }),
  "utf8",
);
console.log(
  JSON.stringify(
    {
      screenshots: summary.screenshots,
      pagesAudited: summary.pagesAudited,
      problems: summary.problems,
      perOption: summary.perOption,
      interactions: Object.fromEntries(
        Object.entries(summary.interactions).map(([key, value]) => [
          key,
          { problems: value.problems.length, errors: value.errors.length },
        ]),
      ),
      reducedMotionProblems: summary.reducedMotionProblems,
    },
    null,
    2,
  ),
);
if (summaryProblems.length > 0) process.exitCode = 1;
