#!/usr/bin/env node
// Capture proposal screenshots + text evidence for issue #996 (play hub craft study).
// Run with: node factory/proposals/play-hub/tools/capture.mjs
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
  "home",
  "signed-in",
  "deck",
  "deck-invalid",
  "casual-queue",
  "casual-hidden",
  "ranked-locked",
  "ranked-queue",
  "private",
  "room",
  "join-error",
  "watch",
  "in-match",
  "result",
  "error",
  "reconnect",
];

const MATRIX = [
  {
    viewport: "desktop-1440",
    width: 1440,
    height: 900,
    theme: "dark",
    states: ALL_STATES,
  },
  {
    viewport: "desktop-1440",
    width: 1440,
    height: 900,
    theme: "light",
    states: ["home", "casual-queue", "ranked-locked", "result"],
  },
  {
    viewport: "mobile-390",
    width: 390,
    height: 844,
    theme: "dark",
    states: [
      "home",
      "deck",
      "deck-invalid",
      "casual-queue",
      "casual-hidden",
      "ranked-locked",
      "ranked-queue",
      "private",
      "room",
      "watch",
      "result",
      "reconnect",
    ],
  },
  {
    viewport: "mobile-390",
    width: 390,
    height: 844,
    theme: "light",
    states: ["home", "casual-queue"],
  },
  {
    viewport: "landscape-844",
    width: 844,
    height: 390,
    theme: "dark",
    states: ["home", "casual-queue"],
  },
];

const urlFor = (option, state, extra = "") =>
  `${pathToFileURL(join(mockups, `option-${option}.html`)).href}?state=${state}${extra}`;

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

async function auditPage(page, option) {
  return page.evaluate((currentOption) => {
    const EPS = 0.75;
    const visible = (el) => {
      if (!(el instanceof Element)) return false;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)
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
      scrollNeeded: Math.max(0, root.scrollHeight - window.innerHeight),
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
      if (
        el.hasAttribute("disabled") ||
        el.closest("[inert]") ||
        el.getAttribute("aria-disabled") === "true"
      )
        continue;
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
    const smallTargets = targets.filter((t) => t.rect.width < 44 - EPS || t.rect.height < 44 - EPS);

    // Text clipping inside the shell (overflow hidden/clip with hidden overflow).
    const clipped = [];
    for (const el of document.querySelectorAll(".shell *")) {
      if (!visible(el)) continue;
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
    for (const el of document.querySelectorAll(".shell *")) {
      if (!visible(el)) continue;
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
      let result = { r: 20, g: 28, b: 34, a: 1 };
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
    for (const container of document.querySelectorAll(".shell")) {
      for (const el of [container, ...container.querySelectorAll("*")]) {
        if (!visible(el) || seenContrast.has(el)) continue;
        seenContrast.add(el);
        if (el.closest("script, style, svg")) continue;
        if (el.closest("[disabled], [inert], [aria-disabled='true']")) continue;
        if (el.getAttribute("aria-hidden") === "true") continue;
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
    for (const el of document.querySelectorAll(
      ".shell input[placeholder], .shell textarea[placeholder]",
    )) {
      if (!visible(el)) continue;
      if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") continue;
      if (document.activeElement === el) continue;
      if (el.value) continue;
      const placeholder = parseColor(getComputedStyle(el, "::placeholder").color);
      if (!placeholder) continue;
      const bg = backgroundOf(el);
      const composed = placeholder.a < 1 ? composite(placeholder, bg) : placeholder;
      const cr = Math.round(ratio(composed, bg) * 100) / 100;
      contrastChecked.push({
        tag: el.tagName.toLowerCase(),
        className: typeof el.className === "string" ? el.className : "",
        testid: el.getAttribute("data-testid") || "",
        text: `placeholder: ${el.getAttribute("placeholder")}`,
        color: getComputedStyle(el, "::placeholder").color,
        background: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        fontSize: getComputedStyle(el).fontSize,
        fontWeight: getComputedStyle(el).fontWeight,
        ratio: cr,
        required: 4.5,
        passes: cr >= 4.5 - 0.01,
        kind: "placeholder",
      });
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
      probes[id].text = textOf(el).slice(0, 160);
      probes[id].role = el.getAttribute("role");
      probes[id].ariaLive = el.getAttribute("aria-live");
      probes[id].ariaLabel = el.getAttribute("aria-label");
      probes[id].ariaInvalid = el.getAttribute("aria-invalid");
      probes[id].ariaChecked = el.getAttribute("aria-checked");
      probes[id].ariaSelected = el.getAttribute("aria-selected");
      probes[id].disabled = el.hasAttribute("disabled");
      probes[id].dataPaused = el.getAttribute("data-paused");
      probes[id].dataAccount = el.getAttribute("data-account");
      if ("value" in el) probes[id].value = el.value;
      probes[id].className = typeof el.className === "string" ? el.className : "";
    }
    const duplicateTestIds = Object.entries(probes)
      .filter(([, probe]) => probe.count > 1)
      .map(([id, probe]) => `${id}×${probe.count}`);

    const liveRegions = Array.from(
      document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="timer"]'),
    )
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute("data-testid") || "",
        role: el.getAttribute("role"),
        ariaLive: el.getAttribute("aria-live"),
        ariaLabel: el.getAttribute("aria-label"),
        text: textOf(el).slice(0, 160),
      }));

    const h1 = Array.from(document.querySelectorAll("h1"))
      .filter(visible)
      .map((el) => textOf(el));
    const mainCount = Array.from(document.querySelectorAll("main")).filter(visible).length;
    const primaryButtons = Array.from(
      document.querySelectorAll(".btn-primary:not(:disabled)"),
    ).filter(visible).length;
    const hub = document.querySelector("main.hub");
    const hubRect = hub ? hub.getBoundingClientRect() : null;
    const bodyText = (document.body.innerText || "").replace(/\s+/g, " ").trim();

    return {
      option: currentOption,
      scroll,
      hubHeight: hubRect ? Math.round(hubRect.height) : null,
      targetsCount: targets.length,
      smallTargets,
      clipped,
      outOfBoundsX,
      contrast: {
        checked: contrastChecked.length,
        min: contrastChecked.length ? Math.min(...contrastChecked.map((item) => item.ratio)) : null,
        failures: contrastFailures,
      },
      probes,
      duplicateTestIds,
      liveRegions,
      h1,
      mainCount,
      primaryButtons,
      hubText: bodyText.slice(0, 3000),
    };
  }, option);
}

function checkState(entry) {
  const problems = [];
  const { option, state, probes, hubText, h1, mainCount, errors, primaryButtons } = entry;
  const probe = (id) => probes[id] || { visible: false, count: 0 };
  const has = (id) => probe(id).visible === true;
  const text = (id) => probe(id).text || "";
  const expect = (condition, label) => {
    if (!condition) problems.push(label);
  };
  expect(h1.length === 1, `expected one h1, got ${h1.length} (${h1.join(" | ")})`);
  expect(mainCount === 1, `expected one main landmark, got ${mainCount}`);
  expect(primaryButtons <= 1, `more than one gold primary button (${primaryButtons})`);
  expect(!has("proposal-demo"), "demo review controls visible in captured page");
  expect(errors.length === 0, `page errors: ${errors.join(" | ")}`);

  if (state === "home") {
    if (option === "c") {
      expect(has("deck-card-starter-annie"), "home: deck shelf missing");
      expect(
        probe("deck-card-starter-annie").ariaChecked === "true",
        "home: default deck not selected",
      );
      expect(has("play-panel"), "home c: play panel missing");
      expect(has("switch-private") && has("switch-watch"), "home: quick links missing");
    } else {
      expect(has("find-panel"), "home: find panel missing");
    }
    expect(
      has("mode-casual") && probe("mode-casual").ariaChecked === "true",
      "home: casual not selected",
    );
    expect(has("find-match"), "home: find-match missing");
    expect(
      text("find-match").includes("Find Casual match"),
      `home: CTA label (${text("find-match")})`,
    );
    expect(probe("account-chip").dataAccount === "guest", "home: account should be guest");
    expect(!has("signin-ranked"), "home: signin-ranked should be hidden");
    expect(!has("queue-status"), "home: queue status should be hidden");
    expect(!has("deck-picker"), "home: deck picker should be hidden");
    if (option === "a") {
      expect(has("open-private"), "home: open-private missing");
      expect(has("join-code-inline"), "home: inline join missing");
      expect(has("watch-code-inline"), "home: inline watch missing");
    }
    if (option === "b") {
      if (entry.width >= 980) {
        expect(has("open-private"), "home: open-private missing");
        expect(has("join-code-inline"), "home: inline join missing");
        expect(has("watch-code-inline"), "home: inline watch missing");
      } else {
        expect(
          has("btab-play") && has("btab-private") && has("btab-watch"),
          "home b mobile: lane tabs missing",
        );
      }
    }
  }

  if (state === "signed-in") {
    expect(
      probe("account-chip").dataAccount === "signed-in",
      "signed-in: account chip not signed in",
    );
    expect(!has("account-signin"), "signed-in: sign in button still visible");
    expect(has("find-match"), "signed-in: find-match missing");
    expect(text("find-match").includes("Find Casual match"), "signed-in: CTA label");
    expect(hubText.includes("1240"), "signed-in: rating 1240 not shown");
  }

  if (state === "deck") {
    if (option === "c") {
      expect(has("deck-card-starter-annie"), "deck c: selected deck card missing");
      expect(has("deck-card-saved-budget"), "deck c: saved deck card missing");
    } else {
      expect(has("deck-picker"), "deck: picker missing");
      expect(has("deck-option-starter-annie"), "deck: annie option missing");
      expect(probe("deck-option-starter-annie").ariaChecked === "true", "deck: annie not checked");
      expect(has("deck-option-saved-budget"), "deck: invalid option missing");
      expect(
        has("deck-use") && probe("deck-use").disabled === false,
        "deck: use deck should be enabled",
      );
    }
  }

  if (state === "deck-invalid") {
    expect(has("deck-issues"), "deck-invalid: issues block missing");
    expect(
      text("deck-issues").includes("isn't legal"),
      `deck-invalid: issues title (${text("deck-issues")})`,
    );
    expect(text("deck-issues").includes("Fix in deck editor"), "deck-invalid: fix link missing");
    expect(hubText.includes("38 cards"), "deck-invalid: deck issue text missing");
    if (option === "c") {
      expect(
        probe("deck-card-saved-budget").ariaChecked === "true",
        "deck-invalid c: invalid card not selected",
      );
      expect(
        has("find-match") && probe("find-match").disabled === true,
        "deck-invalid c: find-match should be disabled",
      );
    } else {
      expect(
        probe("deck-option-saved-budget").ariaChecked === "true",
        "deck-invalid: invalid option not selected",
      );
      expect(
        has("deck-use") && probe("deck-use").disabled === true,
        "deck-invalid: deck-use should be disabled",
      );
    }
  }

  if (state === "casual-queue" || state === "ranked-queue") {
    const mode = state === "ranked-queue" ? "Ranked" : "Casual";
    expect(has("queue-status"), "queue: status missing");
    expect(probe("queue-status").role === "status", "queue: status role missing");
    expect(probe("queue-status").ariaLive === "polite", "queue: aria-live polite missing");
    expect(
      text("queue-status").includes(`Searching for a ${mode} opponent`),
      `queue: status text (${text("queue-status")})`,
    );
    expect(
      has("queue-timer") && probe("queue-timer").role === "timer",
      "queue: timer role missing",
    );
    expect(
      (probe("queue-timer").ariaLabel || "").startsWith("Elapsed"),
      "queue: timer aria-label missing",
    );
    expect(has("queue-hide") && has("queue-cancel"), "queue: hide/cancel missing");
    expect(!has("find-match"), "queue: find-match should be hidden");
    if (state === "ranked-queue") {
      expect(
        probe("account-chip").dataAccount === "signed-in",
        "ranked-queue: account not signed in",
      );
      expect(hubText.includes("1240"), "ranked-queue: 1240 missing");
    }
  }

  if (state === "casual-hidden") {
    expect(has("queue-bar"), "hidden: queue bar missing");
    expect(
      has("queue-status") && text("queue-status").includes("Casual"),
      "hidden: status text missing",
    );
    expect(has("queue-show") && has("queue-cancel"), "hidden: show/cancel missing");
    expect(!has("queue-hide"), "hidden: queue-hide should be hidden");
    expect(
      has("queue-timer") && (probe("queue-timer").ariaLabel || "").startsWith("Elapsed"),
      "hidden: timer missing",
    );
  }

  if (state === "ranked-locked") {
    expect(has("ranked-locked"), "ranked-locked: notice missing");
    expect(
      text("ranked-locked").includes("Ranked uses your account and rating"),
      "ranked-locked: copy missing",
    );
    expect(
      text("ranked-locked").includes("Sign in to play Ranked"),
      "ranked-locked: sign-in CTA missing",
    );
    expect(has("signin-ranked"), "ranked-locked: signin-ranked missing");
    expect(has("play-casual"), "ranked-locked: play-casual missing");
    expect(
      has("mode-ranked") && probe("mode-ranked").ariaChecked === "true",
      "ranked-locked: ranked tile not selected",
    );
    expect(!has("find-match"), "ranked-locked: find-match should be hidden");
    expect(probe("account-chip").dataAccount === "guest", "ranked-locked: account should be guest");
  }

  if (state === "private") {
    expect(
      has("create-room") && probe("create-room").className.includes("btn-primary"),
      "private: create primary missing",
    );
    expect(has("join-room") && has("join-code") && has("join-name"), "private: join form missing");
    expect(has("create-name"), "private: create name missing");
    expect(hubText.includes("Room options"), "private: room options missing");
    expect(!has("queue-status"), "private: queue status unexpected");
  }

  if (state === "room") {
    expect(
      has("room-code") && text("room-code") === "ABCD2345",
      `room: code (${text("room-code")})`,
    );
    expect(
      has("copy-invite") && text("copy-invite").includes("Copy invite link"),
      "room: copy invite missing",
    );
    expect(has("invite-url"), "room: invite url missing");
    expect(has("room-ready") && has("leave-room"), "room: ready/leave missing");
    expect(has("deck-summary"), "room: deck summary missing");
  }

  if (state === "join-error") {
    expect(has("join-code") && probe("join-code").value === "ABC", "join-error: code value");
    expect(probe("join-code").ariaInvalid === "true", "join-error: aria-invalid missing");
    expect(has("join-error"), "join-error: error missing");
    expect(probe("join-error").role === "alert", "join-error: role alert missing");
    expect(
      text("join-error").includes("Enter a room code"),
      `join-error: message (${text("join-error")})`,
    );
  }

  if (state === "watch") {
    expect(has("watch-code") && probe("watch-code").value === "ABCD2345", "watch: code value");
    expect(
      has("watch-room") && probe("watch-room").className.includes("btn-primary"),
      "watch: primary missing",
    );
    expect(h1[0] === "Watch a match", `watch: h1 (${h1[0]})`);
  }

  if (state === "in-match") {
    expect(has("return-table") && has("leave-room"), "in-match: actions missing");
    expect(h1[0] === "Match in progress", `in-match: h1 (${h1[0]})`);
    expect(hubText.includes("You vs Bia"), "in-match: opponent missing");
  }

  if (state === "result") {
    expect(
      has("result-rematch") && text("result-rematch") === "Rematch",
      "result: rematch missing",
    );
    expect(has("rematch-status"), "result: rematch status missing");
    expect(h1[0] === "Match result", `result: h1 (${h1[0]})`);
    expect(hubText.includes("Victory"), "result: headline missing");
  }

  if (state === "error") {
    expect(has("queue-error"), "error: alert missing");
    expect(probe("queue-error").role === "alert", "error: role alert missing");
    expect(
      text("queue-error").includes("Could not reach the game server"),
      `error: copy (${text("queue-error")})`,
    );
    expect(has("retry-match"), "error: retry missing");
    expect(!has("queue-status"), "error: queue status unexpected");
  }

  if (state === "reconnect") {
    expect(has("reconnect-banner"), "reconnect: banner missing");
    expect(text("reconnect-banner").includes("Reconnecting"), "reconnect: copy missing");
    expect(probe("reconnect-banner").role === "status", "reconnect: role status missing");
    expect(
      (probe("queue-timer").ariaLabel || "").includes("paused"),
      "reconnect: timer not paused",
    );
    expect(probe("queue-timer").dataPaused === "true", "reconnect: data-paused missing");
    expect(has("queue-retry") && has("queue-cancel"), "reconnect: retry/cancel missing");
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
    page.on("pageerror", (error) => errors.push(String(error)));
    const problems = [];
    const expect = (condition, label) => {
      if (!condition) problems.push(`${option}: ${label}`);
    };
    const baseUrl = pathToFileURL(join(mockups, `option-${option}.html`)).href;
    const goto = async (state) => {
      await page.goto(`${baseUrl}?state=${state}&capture=1`, { waitUntil: "load" });
      await page.waitForTimeout(50);
    };
    const probe = async (id) => {
      const loc = page.getByTestId(id);
      if ((await loc.count()) === 0) return { visible: false, count: 0 };
      return loc.first().evaluate((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          visible:
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            Number(style.opacity) > 0 &&
            rect.width > 0 &&
            rect.height > 0,
          text: (el.textContent || "").replace(/\s+/g, " ").trim(),
          disabled: el.hasAttribute("disabled"),
          ariaChecked: el.getAttribute("aria-checked"),
          ariaSelected: el.getAttribute("aria-selected"),
          ariaInvalid: el.getAttribute("aria-invalid"),
          ariaLabel: el.getAttribute("aria-label"),
          role: el.getAttribute("role"),
          ariaLive: el.getAttribute("aria-live"),
          dataAccount: el.getAttribute("data-account"),
          dataPaused: el.getAttribute("data-paused"),
          value: "value" in el ? el.value : undefined,
          className: typeof el.className === "string" ? el.className : "",
        };
      });
    };
    const has = async (id) => (await probe(id)).visible === true;
    const text = async (id) => (await probe(id)).text || "";
    const focusId = () =>
      page.evaluate(() => document.activeElement?.getAttribute("data-testid") || "");
    const click = async (id) => {
      await page.getByTestId(id).click();
      await page.waitForTimeout(25);
    };
    const fill = async (id, value) => {
      await page.getByTestId(id).fill(value);
      await page.waitForTimeout(20);
    };

    // home + deck flow
    await goto("home");
    expect((await text("find-match")).includes("Find Casual match"), "home CTA label");
    expect((await probe("mode-casual")).ariaChecked === "true", "home casual selected");
    expect((await probe("account-chip")).dataAccount === "guest", "home account guest");
    if (option === "c") {
      await click("deck-card-saved-budget");
      expect(await has("deck-issues"), "c: invalid deck issues missing");
      expect(
        (await probe("find-match")).disabled === true,
        "c: find-match not disabled for invalid deck",
      );
      expect((await text("deck-issues")).includes("38 cards"), "c: issue copy missing");
      await click("deck-card-starter-garen");
      expect(!(await has("deck-issues")), "c: issues still visible after legal deck");
      expect(
        (await probe("deck-card-starter-garen")).ariaChecked === "true",
        "c: garen not selected",
      );
      expect((await probe("find-match")).disabled === false, "c: find-match still disabled");
    } else {
      await click("deck-change");
      expect(await has("deck-picker"), "deck picker did not open");
      expect(
        (await page.locator('[data-testid^="deck-option-"]').count()) === 4,
        "deck picker options",
      );
      await click("deck-option-saved-budget");
      expect(await has("deck-issues"), "invalid deck issues missing");
      expect((await probe("deck-use")).disabled === true, "use deck not disabled for invalid deck");
      await click("deck-option-starter-garen");
      expect(
        (await probe("deck-use")).disabled === false,
        "use deck still disabled for legal deck",
      );
      await click("deck-use");
      expect(!(await has("deck-picker")), "deck picker did not close");
      expect((await text("selected-deck-name")).includes("Garen"), "selected deck did not update");
      expect(
        (await probe("find-match")).disabled === false,
        "find-match disabled after legal deck",
      );
    }

    // ranked locked -> sign in -> ranked queue
    await goto("home");
    await click("mode-ranked");
    expect(await has("ranked-locked"), "ranked notice missing");
    expect(await has("signin-ranked"), "signin-ranked missing");
    expect(!(await has("find-match")), "find-match should be hidden while ranked locked");
    expect((await focusId()) === "mode-ranked", `mode-ranked focus (${await focusId()})`);
    await click("play-casual");
    expect(!(await has("ranked-locked")), "ranked notice still visible after casual");
    expect(
      (await probe("mode-casual")).ariaChecked === "true",
      "casual not selected after play-casual",
    );
    expect(await has("find-match"), "find-match missing after casual");
    await click("mode-ranked");
    await click("signin-ranked");
    expect(
      (await probe("account-chip")).dataAccount === "signed-in",
      "account not signed in after signin-ranked",
    );
    expect(
      (await text("find-match")).includes("Find Ranked match"),
      "find-match label after signin",
    );
    expect(!(await has("signin-ranked")), "signin-ranked still visible");
    expect((await focusId()) === "find-match", `focus after signin (${await focusId()})`);
    await click("find-match");
    expect(await has("queue-status"), "queue status missing after find");
    expect(
      (await text("queue-status")).includes("Searching for a Ranked opponent"),
      "ranked queue text",
    );
    expect((await probe("queue-timer")).role === "timer", "queue timer role");
    const timer0 = (await probe("queue-timer")).ariaLabel;
    await page.waitForTimeout(1150);
    const timer1 = (await probe("queue-timer")).ariaLabel;
    expect(timer1 !== timer0, `queue timer did not advance (${timer0} -> ${timer1})`);
    expect((await focusId()) === "queue-cancel", `focus after find (${await focusId()})`);
    await click("queue-hide");
    expect(await has("queue-bar"), "queue bar missing after hide");
    expect(await has("queue-show"), "queue show missing after hide");
    expect(!(await has("queue-hide")), "queue-hide still visible after hide");
    expect((await focusId()) === "queue-show", `focus after hide (${await focusId()})`);
    await click("queue-show");
    expect(!(await has("queue-bar")), "queue bar still visible after show");
    expect(await has("queue-hide"), "queue-hide missing after show");
    expect((await focusId()) === "queue-hide", `focus after show (${await focusId()})`);
    await click("queue-cancel");
    expect(await has("find-match"), "find-match missing after cancel");
    expect(!(await has("queue-status")), "queue status still visible after cancel");
    expect((await text("hub-notice")).includes("Search cancelled"), "cancel notice missing");
    expect((await focusId()) === "find-match", `focus after cancel (${await focusId()})`);

    // demo states: casual queue, hidden, reconnect, error
    await goto("casual-queue");
    expect(
      (await text("queue-status")).includes("Searching for a Casual opponent"),
      "casual queue text",
    );
    expect((await probe("queue-status")).ariaLive === "polite", "casual queue aria-live");
    expect(await has("queue-hide"), "casual queue hide missing");
    await goto("casual-hidden");
    expect(await has("queue-bar"), "casual hidden bar missing");
    expect(await has("queue-show"), "casual hidden show missing");
    await click("queue-show");
    expect(await has("queue-hide"), "show did not return to queue panel");
    await click("queue-cancel");
    expect(await has("find-match"), "cancel from hidden did not return home");
    await goto("reconnect");
    expect((await text("reconnect-banner")).includes("Reconnecting"), "reconnect banner copy");
    expect(
      ((await probe("queue-timer")).ariaLabel || "").includes("paused"),
      "reconnect timer label",
    );
    expect(await has("queue-retry"), "reconnect retry missing");
    await click("queue-retry");
    expect(!(await has("reconnect-banner")), "reconnect banner still visible after retry");
    expect(await has("queue-hide"), "queue panel missing after retry");
    await goto("error");
    expect((await text("queue-error")).includes("Could not reach the game server"), "error copy");
    expect((await probe("queue-error")).role === "alert", "error role");
    await click("retry-match");
    expect(await has("queue-status"), "retry did not start queue");

    // private -> invalid then valid join -> room copy/ready/leave
    await goto("private");
    expect(
      (await probe("create-room")).className.includes("btn-primary"),
      "create-room not primary",
    );
    expect((await probe("join-code")).value === "", "join-code not empty");
    await fill("join-code", "abc");
    expect((await probe("join-code")).value === "ABC", "join-code did not uppercase");
    await click("join-room");
    expect(await has("join-error"), "join error missing");
    expect((await probe("join-error")).role === "alert", "join error role");
    expect((await text("join-error")).includes("Enter a room code"), "join error copy");
    expect((await probe("join-code")).ariaInvalid === "true", "join aria-invalid missing");
    expect((await focusId()) === "join-code", `join focus after error (${await focusId()})`);
    await fill("join-code", "abcd2345");
    await click("join-room");
    expect((await text("room-code")) === "ABCD2345", `room code (${await text("room-code")})`);
    expect(await has("copy-invite"), "copy-invite missing");
    expect((await focusId()) === "copy-invite", `room focus (${await focusId()})`);
    await click("copy-invite");
    expect((await text("copy-invite")).includes("Link copied"), "copy button label");
    expect((await text("copy-status")).includes("Invite link copied"), "copy status text");
    await click("room-ready");
    expect((await text("room-status")).includes("You're ready"), "ready status text");
    expect(await has("room-unready"), "cancel ready missing");
    expect((await focusId()) === "room-unready", `ready focus (${await focusId()})`);
    await click("room-unready");
    expect((await probe("room-ready")).disabled === false, "room-ready not enabled after cancel");
    expect((await focusId()) === "room-ready", `unready focus (${await focusId()})`);
    await click("leave-room");
    expect(await has("find-match"), "leave room did not go home");

    // create room flow
    await goto("private");
    await click("create-room");
    expect((await text("room-code")) === "ABCD2345", "create did not open room");
    expect(await has("copy-invite"), "create room copy-invite missing");
    await click("leave-room");
    expect(await has("find-match"), "leave created room did not go home");

    // static join-error state
    await goto("join-error");
    expect(await has("join-error"), "join-error state missing alert");
    expect((await probe("join-code")).ariaInvalid === "true", "join-error state aria-invalid");
    expect((await probe("join-code")).value === "ABC", "join-error state value");

    // home inline join (A/B) or quick-link switches (C)
    await goto("home");
    if (option === "c") {
      await click("switch-private");
      expect(await has("create-room"), "c: switch-private did not open private view");
      await click("back-home");
      await click("switch-watch");
      expect(await has("watch-code"), "c: switch-watch did not open watch view");
      await click("back-home");
    } else {
      await fill("join-code-inline", "a");
      await click("join-room-inline");
      expect(await has("join-error-inline"), "inline join error missing");
      expect((await probe("join-error-inline")).role === "alert", "inline join error role");
      await fill("join-code-inline", "ABCD2345");
      await click("join-room-inline");
      expect((await text("room-code")) === "ABCD2345", "inline join did not open room");
      await goto("home");
      await fill("watch-code-inline", "ABCD2345");
      await click("watch-room-inline");
      expect((await text("watch-status")).includes("Opening room ABCD2345"), "inline watch status");
      expect(
        (await page.locator("h1").textContent())?.trim() === "Watch a match",
        "inline watch view",
      );
    }

    // watch flows
    await goto("watch");
    expect((await probe("watch-code")).value === "ABCD2345", "watch state code value");
    expect((await probe("watch-room")).className.includes("btn-primary"), "watch primary missing");
    await click("watch-room");
    expect((await text("watch-status")).includes("Opening room ABCD2345"), "watch status");
    await fill("watch-code", "z");
    await click("watch-room");
    expect(await has("watch-error"), "watch error missing");
    expect((await probe("watch-error")).role === "alert", "watch error role");
    expect((await focusId()) === "watch-code", `watch error focus (${await focusId()})`);

    // result / rematch
    await goto("result");
    expect((await text("result-rematch")) === "Rematch", "rematch label");
    await click("result-rematch");
    expect((await probe("result-rematch")).disabled === true, "rematch not disabled after click");
    expect(
      (await text("result-rematch")).includes("Waiting for Opponent"),
      "rematch waiting label",
    );
    expect((await text("rematch-status")).includes("Rematch requested"), "rematch status copy");
    await click("back-play");
    expect(await has("find-match"), "back-play did not return home");

    // in-match
    await goto("in-match");
    await click("return-table");
    expect((await text("inline-note")).includes("Opening the table"), "return-table status");
    await click("leave-room");
    expect(await has("find-match"), "leave in-match did not go home");

    // demo controls (visible without capture=1)
    await page.goto(`${baseUrl}?state=home`, { waitUntil: "load" });
    await page.waitForTimeout(50);
    expect(await page.getByTestId("proposal-demo").isVisible(), "demo fab not visible");
    await click("proposal-demo");
    expect(await has("demo-panel"), "demo panel did not open");
    expect(
      (await page.locator('[data-testid^="demo-state-"]').count()) === ALL_STATES.length,
      "demo state count",
    );
    await click("demo-state-casual-queue");
    expect(await has("queue-status"), "demo state did not switch");
    await click("demo-theme");
    expect(
      (await page.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "light",
      "demo theme did not switch",
    );
    await click("demo-close");
    expect(!(await has("demo-panel")), "demo panel did not close");

    results[option] = { problems, errors };
    allProblems.push(...problems);
    if (errors.length) allErrors.push(`${option}: ${errors.join(" | ")}`);
    await context.close();
  }

  // Option B mobile lane tabs.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(`${pathToFileURL(join(mockups, "option-b.html")).href}?state=home&capture=1`, {
      waitUntil: "load",
    });
    await page.waitForTimeout(60);
    const visible = (id) => page.getByTestId(id).isVisible();
    const checks = [];
    const expect = (condition, label) => {
      if (!condition) checks.push(label);
    };
    expect(await visible("btab-private"), "b mobile: private tab missing");
    await page.getByTestId("btab-private").click();
    expect(await visible("open-private"), "b mobile: private lane hidden");
    expect(!(await visible("find-panel")), "b mobile: play lane still visible on private tab");
    await page.getByTestId("btab-watch").click();
    expect(await visible("watch-code-inline"), "b mobile: watch lane hidden");
    expect(!(await visible("open-private")), "b mobile: private section visible on watch tab");
    await page.getByTestId("btab-play").click();
    expect(await visible("find-panel"), "b mobile: play lane hidden on play tab");
    results["b-mobile-tabs"] = { problems: checks, errors };
    allProblems.push(...checks.map((c) => `b-mobile-tabs: ${c}`));
    if (errors.length) allErrors.push(`b-mobile-tabs: ${errors.join(" | ")}`);
    await context.close();
  }
  return { results, problems: allProblems, errors: allErrors };
}

async function verifyReducedMotion(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const results = {};
  for (const option of OPTIONS) {
    await page.goto(
      `${pathToFileURL(join(mockups, `option-${option}.html`)).href}?state=casual-queue&capture=1`,
      { waitUntil: "load" },
    );
    await page.waitForTimeout(80);
    results[option] = await page.evaluate(() => {
      const pick = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          animationName: style.animationName,
          animationDuration: style.animationDuration,
          transitionDuration: style.transitionDuration,
        };
      };
      return {
        pulse: pick(".queue-pulse"),
        button: pick(".btn"),
        tile: pick(".mode-tile"),
      };
    });
  }
  await context.close();
  return results;
}

/* ---------------- main ---------------- */
async function main() {
  await mkdir(screenshotsDir, { recursive: true });
  await mkdir(ariaDir, { recursive: true });
  const browser = await chromium.launch();
  const audit = {
    generatedAt: new Date().toISOString(),
    screenshots: [],
    pages: [],
  };
  try {
    for (const option of OPTIONS) {
      await mkdir(join(screenshotsDir, `option-${option}`), { recursive: true });
      for (const entry of MATRIX) {
        const context = await browser.newContext({
          viewport: { width: entry.width, height: entry.height },
          deviceScaleFactor: 1,
        });
        const page = await context.newPage();
        for (const state of entry.states) {
          const errors = [];
          const onError = (error) => errors.push(String(error));
          page.on("pageerror", onError);
          const extra = `&capture=1&theme=${entry.theme}`;
          await page.goto(urlFor(option, state, extra), { waitUntil: "load" });
          await settle(page);
          const data = await auditPage(page, option);
          const rel = `option-${option}/${entry.viewport}-${entry.theme}-${state}.png`;
          await page.screenshot({ path: join(screenshotsDir, rel) });
          const aria = await page.locator("body").ariaSnapshot();
          const ariaRel = `evidence/aria/option-${option}-${entry.viewport}-${entry.theme}-${state}.txt`;
          await writeFile(
            join(
              evidenceDir,
              "aria",
              `option-${option}-${entry.viewport}-${entry.theme}-${state}.txt`,
            ),
            aria,
            "utf8",
          );
          page.off("pageerror", onError);
          const pageEntry = {
            option,
            viewport: entry.viewport,
            width: entry.width,
            height: entry.height,
            theme: entry.theme,
            state,
            file: `screenshots/${rel}`,
            ariaFile: ariaRel,
            errors,
            ...data,
          };
          audit.screenshots.push({
            option,
            viewport: entry.viewport,
            theme: entry.theme,
            state,
            file: `screenshots/${rel}`,
            ariaFile: ariaRel,
          });
          audit.pages.push(pageEntry);
        }
        await context.close();
      }
    }
    audit.interactions = await verifyInteractions(browser);
    audit.reducedMotion = await verifyReducedMotion(browser);
  } finally {
    await browser.close();
  }
  await writeFile(
    join(evidenceDir, "audit.json"),
    await prettierFormat(JSON.stringify(audit, null, 2), { parser: "json" }),
    "utf8",
  );

  const problems = [];
  for (const pageEntry of audit.pages) {
    const key = `${pageEntry.option}/${pageEntry.viewport}/${pageEntry.theme}/${pageEntry.state}`;
    if (pageEntry.errors.length) {
      problems.push(`${key}: page errors ${pageEntry.errors.join(" | ")}`);
    }
    if (pageEntry.scroll.overflowX) {
      problems.push(`${key}: horizontal overflow ${JSON.stringify(pageEntry.scroll)}`);
    }
    if (pageEntry.smallTargets.length) {
      problems.push(
        `${key}: small targets ${pageEntry.smallTargets.map((t) => `${t.testid || t.label || t.tag} ${t.rect.width}x${t.rect.height}`).join(", ")}`,
      );
    }
    if (pageEntry.clipped.length) {
      problems.push(
        `${key}: clipped text ${pageEntry.clipped.map((c) => `${c.className || c.tag}:${c.text}`).join(" | ")}`,
      );
    }
    if (pageEntry.outOfBoundsX.length) {
      problems.push(
        `${key}: out of bounds X ${pageEntry.outOfBoundsX.map((c) => `${c.className || c.tag}:${c.text} ${c.left}..${c.right}`).join(" | ")}`,
      );
    }
    if (pageEntry.contrast.failures.length) {
      problems.push(
        `${key}: contrast failures ${pageEntry.contrast.failures.map((c) => `${c.className || c.testid || c.tag} ${c.ratio}<${c.required} (${c.text})`).join(" | ")}`,
      );
    }
    if (pageEntry.duplicateTestIds.length) {
      problems.push(`${key}: duplicate testids ${pageEntry.duplicateTestIds.join(", ")}`);
    }
    for (const stateProblem of checkState(pageEntry)) {
      problems.push(`${key}: ${stateProblem}`);
    }
  }
  if (audit.interactions.errors.length) {
    problems.push(`interactions: page errors ${audit.interactions.errors.join(" | ")}`);
  }
  problems.push(...audit.interactions.problems);
  for (const option of OPTIONS) {
    const motion = audit.reducedMotion[option];
    for (const [name, value] of Object.entries(motion)) {
      if (value === null) continue;
      if (value.animationName !== "none" || parseFloat(value.transitionDuration) > 0.001) {
        problems.push(`reduced-motion/${option}/${name}: ${JSON.stringify(value)}`);
      }
    }
  }

  const perViewport = {};
  for (const pageEntry of audit.pages) {
    const key = `${pageEntry.viewport}-${pageEntry.theme}`;
    perViewport[key] = perViewport[key] || {
      pages: 0,
      maxScrollNeeded: 0,
      maxScrollHeight: 0,
      minContrast: Infinity,
    };
    perViewport[key].pages += 1;
    perViewport[key].maxScrollNeeded = Math.max(
      perViewport[key].maxScrollNeeded,
      pageEntry.scroll.scrollNeeded,
    );
    perViewport[key].maxScrollHeight = Math.max(
      perViewport[key].maxScrollHeight,
      pageEntry.scroll.scrollHeight,
    );
    if (pageEntry.contrast.min !== null) {
      perViewport[key].minContrast = Math.min(perViewport[key].minContrast, pageEntry.contrast.min);
    }
  }
  const minContrastByPage = [];
  for (const pageEntry of audit.pages) {
    if (pageEntry.contrast.min === null) continue;
    minContrastByPage.push({
      key: `${pageEntry.option}/${pageEntry.viewport}/${pageEntry.theme}/${pageEntry.state}`,
      min: pageEntry.contrast.min,
    });
  }
  minContrastByPage.sort((a, b) => a.min - b.min);
  const summary = {
    screenshots: audit.screenshots.length,
    auditedPages: audit.pages.length,
    options: OPTIONS.length,
    states: ALL_STATES.length,
    problems,
    perViewport,
    lowestContrast: minContrastByPage.slice(0, 5),
    interactions: Object.fromEntries(
      Object.entries(audit.interactions.results).map(([key, value]) => [
        key,
        { problems: value.problems.length, errors: value.errors.length },
      ]),
    ),
  };
  await writeFile(
    join(evidenceDir, "summary.json"),
    await prettierFormat(JSON.stringify(summary, null, 32), { parser: "json" }),
    "utf8",
  );
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
