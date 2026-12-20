#!/usr/bin/env node
// Capture proposal screenshots + text evidence for issue #989.
// Run with: node factory/proposals/response-modal/tools/capture.mjs
// Screenshots are for human review; this script never reads them back.

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const proposal = resolve(here, "..");
const mockups = join(proposal, "mockups");
const screenshotsDir = join(proposal, "screenshots");
const evidenceDir = join(proposal, "evidence");
const ariaDir = join(evidenceDir, "aria");

const OPTIONS = ["a", "b", "c"];

const BASE_SHOTS = [
  { viewport: "desktop-1440", width: 1440, height: 900, state: "response" },
  {
    viewport: "desktop-1440",
    width: 1440,
    height: 900,
    state: "response",
    suffix: "response-light",
    theme: "light",
  },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "response-notimer" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "minimized" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "reconnect" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "no-response" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "own-action" },
  { viewport: "mobile-390", width: 390, height: 844, state: "response" },
  { viewport: "mobile-390", width: 390, height: 844, state: "minimized" },
  { viewport: "mobile-390", width: 390, height: 844, state: "no-response" },
  { viewport: "mobile-390", width: 390, height: 844, state: "own-action" },
  { viewport: "landscape-844", width: 844, height: 390, state: "response" },
  { viewport: "landscape-844", width: 844, height: 390, state: "minimized" },
  { viewport: "landscape-844", width: 844, height: 390, state: "no-response" },
  { viewport: "landscape-844", width: 844, height: 390, state: "own-action" },
];

const shotsFor = (option) => {
  const shots = [...BASE_SHOTS];
  if (option === "b") {
    const index = shots.findIndex(
      (shot) => shot.viewport === "desktop-1440" && shot.state === "response-notimer",
    );
    shots.splice(index + 1, 0, {
      viewport: "desktop-1440",
      width: 1440,
      height: 900,
      state: "pass-confirm",
    });
  }
  return shots;
};

const urlFor = (option, state, extra = "") =>
  `${pathToFileURL(join(mockups, `option-${option}.html`)).href}?state=${state}&capture=1${extra}`;

async function settle(page) {
  await page.waitForLoadState("load");
  await page
    .evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 700))]))
    .catch(() => {});
  await page
    .waitForFunction(
      () => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
      null,
      { timeout: 8_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(120);
}

async function auditPage(page) {
  return page.evaluate(() => {
    const eps = 0.75;
    const visible = (el) => {
      if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return false;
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
    const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240);
    const intersects = (a, b) => {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return width > 2 && height > 2;
    };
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
    };

    const targets = Array.from(
      document.querySelectorAll(
        'button, a[href], input, select, textarea, [role="button"], [role="switch"]',
      ),
    )
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute("data-testid") || "",
        label:
          el.getAttribute("aria-label") ||
          el.getAttribute("data-testid") ||
          textOf(el).slice(0, 48) ||
          el.id ||
          "",
        rect: rectOf(el),
        disabled: el.hasAttribute("disabled") || el.closest("[inert]") !== null,
      }));
    const smallTargets = targets.filter(
      (t) => !t.disabled && (t.rect.width < 44 - eps || t.rect.height < 44 - eps),
    );

    const selectors = [
      ".response-dialog",
      ".response-layer",
      ".response-reopen-bar",
      ".response-pill",
      ".response-head",
      ".response-body",
      ".response-footer",
      ".response-primary",
      ".response-pass",
      ".response-row[aria-pressed='true']",
      ".response-tile[aria-pressed='true']",
      ".response-guard",
      ".response-reconnect",
      ".response-timer",
      ".spotlight-chip",
      ".focus-hero",
      ".chain-panel",
      ".chain-respond",
      ".action-btn",
    ];
    const surfaces = {};
    for (const selector of selectors) {
      const el = Array.from(document.querySelectorAll(selector)).find(visible);
      if (!el) continue;
      const style = getComputedStyle(el);
      surfaces[selector] = {
        rect: rectOf(el),
        text: textOf(el),
        display: style.display,
        color: style.color,
        backgroundColor: style.backgroundColor,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        role: el.getAttribute("role"),
        ariaModal: el.getAttribute("aria-modal"),
        ariaLabelledby: el.getAttribute("aria-labelledby"),
        ariaDescribedby: el.getAttribute("aria-describedby"),
        disabled: el.hasAttribute("disabled"),
        animationName: style.animationName,
        transitionDuration: style.transitionDuration,
        overflow: style.overflow,
      };
    }

    const dialog = Array.from(document.querySelectorAll(".response-dialog")).find(visible) || null;
    const dialogRect = dialog ? dialog.getBoundingClientRect() : null;
    const modalFit = dialog
      ? {
          rect: rectOf(dialog),
          inViewport:
            dialogRect.left >= -1 &&
            dialogRect.top >= -1 &&
            dialogRect.right <= window.innerWidth + 1 &&
            dialogRect.bottom <= window.innerHeight + 1,
          scrollWidth: dialog.scrollWidth,
          clientWidth: dialog.clientWidth,
          scrollHeight: dialog.scrollHeight,
          clientHeight: dialog.clientHeight,
          noHorizontalOverflow: dialog.scrollWidth <= dialog.clientWidth + 2,
          noVerticalOverflow: dialog.scrollHeight <= dialog.clientHeight + 2,
          bodyOverflow:
            dialog.querySelector(".response-body") !== null
              ? {
                  scrollHeight: dialog.querySelector(".response-body").scrollHeight,
                  clientHeight: dialog.querySelector(".response-body").clientHeight,
                }
              : null,
          centerDeltaX:
            Math.round((dialogRect.left + dialogRect.width / 2 - window.innerWidth / 2) * 10) / 10,
          topGap: Math.round(dialogRect.top),
          bottomGap: Math.round(window.innerHeight - dialogRect.bottom),
        }
      : null;

    const buttonRects = dialog
      ? Array.from(dialog.querySelectorAll("button"))
          .filter(visible)
          .map((el) => ({
            testid: el.getAttribute("data-testid") || el.getAttribute("data-action") || "",
            text: textOf(el),
            rect: rectOf(el),
          }))
      : [];
    const buttonOverlaps = [];
    for (let i = 0; i < buttonRects.length; i += 1) {
      for (let j = i + 1; j < buttonRects.length; j += 1) {
        const a = buttonRects[i];
        const b = buttonRects[j];
        const aRect = dialog.querySelector(
          `[data-testid="${a.testid}"], [data-action="${a.testid}"]`,
        );
        const bRect = dialog.querySelector(
          `[data-testid="${b.testid}"], [data-action="${b.testid}"]`,
        );
        if (
          aRect &&
          bRect &&
          intersects(aRect.getBoundingClientRect(), bRect.getBoundingClientRect())
        ) {
          buttonOverlaps.push({ a: a.testid || a.text, b: b.testid || b.text });
        }
      }
    }

    const modalContainers = Array.from(
      document.querySelectorAll(
        ".response-dialog, .response-reopen-bar, .response-pill, .focus-hero, .chain-panel, .spotlight-chip, .action-btn",
      ),
    ).filter(visible);
    const clipped = [];
    const outOfBounds = [];
    const seen = new Set();
    for (const container of modalContainers) {
      const cRect = container.getBoundingClientRect();
      for (const el of [container, ...container.querySelectorAll("*")]) {
        if (!visible(el) || seen.has(el)) continue;
        seen.add(el);
        if (!textOf(el)) continue;
        const style = getComputedStyle(el);
        const overflow = `${style.overflowX} ${style.overflowY}`;
        const horizontalClip =
          (style.overflowX === "hidden" || style.overflowX === "clip") &&
          el.scrollWidth > el.clientWidth + 2;
        const verticalClip =
          (style.overflowY === "hidden" || style.overflowY === "clip") &&
          el.scrollHeight > el.clientHeight + 2;
        if (horizontalClip || verticalClip) {
          clipped.push({
            container: container.className,
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === "string" ? el.className : "",
            text: textOf(el),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            overflow,
          });
        }
        if (style.position !== "fixed" && !el.closest(".plate-clock")) {
          const r = el.getBoundingClientRect();
          if (
            r.left < cRect.left - 2 ||
            r.right > cRect.right + 2 ||
            r.top < cRect.top - 2 ||
            r.bottom > cRect.bottom + 2
          ) {
            outOfBounds.push({
              container: container.className,
              tag: el.tagName.toLowerCase(),
              className: typeof el.className === "string" ? el.className : "",
              text: textOf(el),
              rect: rectOf(el),
              containerRect: rectOf(container),
            });
          }
        }
      }
    }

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
    const contrastContainers = Array.from(
      document.querySelectorAll(
        ".response-dialog, .response-reopen-bar, .response-pill, .response-primary, .response-pass, .response-row, .response-tile, .response-guard, .response-reconnect, .response-timer, .response-head, .response-footer, .focus-hero, .chain-panel, .chain-respond, .action-btn, .spotlight-chip, .plate, .header, .score, .source",
      ),
    ).filter(visible);
    const seenContrast = new Set();
    for (const container of contrastContainers) {
      for (const el of [container, ...container.querySelectorAll("*")]) {
        if (!visible(el) || seenContrast.has(el)) continue;
        seenContrast.add(el);
        const ownText = Array.from(el.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent || "")
          .join("")
          .trim();
        if (!ownText) continue;
        if (el.closest("[disabled], [inert]")) continue;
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
        });
      }
    }
    const contrastFailures = contrastChecked.filter((item) => !item.passes);

    const protectedSelectors = [
      ".card-art",
      ".hand-card",
      ".bf",
      ".header .back",
      ".rail-btn",
      ".title",
      ".score",
    ];
    const surfaceSelectors = [
      ".response-pill",
      ".response-reopen-bar",
      ".spotlight-chip",
      ".focus-hero",
      ".chain-panel",
      ".action-btn",
      ".chain-respond",
    ];
    const overlaps = [];
    if (!dialog) {
      const protectedEls = protectedSelectors
        .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
        .filter(visible);
      const cueSurfaces = surfaceSelectors
        .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
        .filter(visible);
      for (const surface of cueSurfaces) {
        const sRect = surface.getBoundingClientRect();
        for (const other of protectedEls) {
          if (surface.contains(other) || other.contains(surface)) continue;
          if (intersects(sRect, other.getBoundingClientRect())) {
            overlaps.push({
              surface: surface.className,
              surfaceText: textOf(surface).slice(0, 60),
              other: other.className,
              otherText: textOf(other).slice(0, 60),
              surfaceRect: rectOf(surface),
              otherRect: rectOf(other),
            });
          }
        }
      }
    }

    const active = document.activeElement;
    const focus = {
      tag: active ? active.tagName.toLowerCase() : null,
      testid: active ? active.getAttribute("data-testid") || "" : "",
      text: active instanceof Element ? textOf(active).slice(0, 80) : "",
      insideDialog: dialog ? dialog.contains(active) : false,
      isPass:
        active instanceof Element ? active.getAttribute("data-testid") === "response-pass" : false,
    };
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'))
      .filter(visible)
      .map((el) => ({
        testid: el.getAttribute("data-testid") || "",
        role: el.getAttribute("role"),
        ariaModal: el.getAttribute("aria-modal"),
        ariaLabelledby: el.getAttribute("aria-labelledby"),
        ariaDescribedby: el.getAttribute("aria-describedby"),
        title: el.querySelector("#response-title")?.textContent?.trim() || "",
        text: textOf(el).slice(0, 200),
      }));
    const matchRoot = document.querySelector("#match-root");
    const passButton = dialog
      ? Array.from(dialog.querySelectorAll("button")).find(
          (el) =>
            el.getAttribute("data-testid") === "response-pass" ||
            el.getAttribute("data-testid") === "response-pass-anyway",
        )
      : null;
    const primaryButton = dialog
      ? Array.from(dialog.querySelectorAll("button")).find(
          (el) =>
            el.getAttribute("data-testid") === "response-primary" ||
            el.getAttribute("data-testid") === "response-keep",
        )
      : null;
    const liveRegions = Array.from(
      document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="timer"]'),
    )
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role"),
        ariaLive: el.getAttribute("aria-live"),
        ariaLabel: el.getAttribute("aria-label"),
        testid: el.getAttribute("data-testid") || "",
        text: textOf(el).slice(0, 160),
      }));

    return {
      scroll,
      targetsCount: targets.length,
      smallTargets,
      surfaces,
      modalFit,
      buttonOverlaps,
      clipped,
      outOfBounds,
      overlaps,
      passCheck: passButton
        ? {
            text: textOf(passButton),
            backgroundColor: getComputedStyle(passButton).backgroundColor,
            color: getComputedStyle(passButton).color,
            primaryText: primaryButton ? textOf(primaryButton) : "",
            primaryBackgroundColor: primaryButton
              ? getComputedStyle(primaryButton).backgroundColor
              : "",
            gapToPrimary:
              primaryButton && passButton
                ? (() => {
                    const a = primaryButton.getBoundingClientRect();
                    const b = passButton.getBoundingClientRect();
                    const verticalOverlap = b.top < a.bottom && b.bottom > a.top;
                    if (verticalOverlap)
                      return Math.round(Math.max(b.left - a.right, a.left - b.right));
                    return Math.round(Math.max(b.top - a.bottom, a.top - b.bottom));
                  })()
                : null,
          }
        : null,
      contrast: {
        checked: contrastChecked.length,
        min: contrastChecked.length ? Math.min(...contrastChecked.map((item) => item.ratio)) : null,
        failures: contrastFailures,
      },
      liveRegions,
      focus,
      dialogs,
      modalOpen: dialog !== null,
      matchRootAriaHidden: matchRoot ? matchRoot.getAttribute("aria-hidden") : null,
      stateKey:
        document.querySelector('[data-testid="match-table"]')?.getAttribute("data-state") || "",
      headerStatus: textOf(
        document.querySelector('[data-testid="header-status"]') || document.body,
      ),
    };
  });
}

async function verifyInteractions(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const results = {};
  const problems = [];
  const expect = (condition, label) => {
    if (!condition) problems.push(label);
  };
  for (const option of OPTIONS) {
    const base = pathToFileURL(join(mockups, `option-${option}.html`)).href;
    await page.goto(`${base}?state=response`);
    await settle(page);
    const dialogVisible = await page.getByTestId("response-dialog").isVisible();
    const roleDialog = await page.getByTestId("response-dialog").getAttribute("role");
    const ariaModal = await page.getByTestId("response-dialog").getAttribute("aria-modal");
    const title = await page.locator("#response-title").textContent();
    const initialFocus = await page.evaluate(() => ({
      testid: document.activeElement?.getAttribute("data-testid") || "",
      isPass: document.activeElement?.getAttribute("data-testid") === "response-pass",
    }));
    expect(dialogVisible, `${option}: dialog visible on response`);
    expect(roleDialog === "dialog", `${option}: role=dialog`);
    expect(ariaModal === "true", `${option}: aria-modal=true`);
    expect(title?.trim() === "Gust", `${option}: title Gust`);
    expect(
      initialFocus.testid === "response-option-defy" && !initialFocus.isPass,
      `${option}: initial focus is Defy option, not Pass (${JSON.stringify(initialFocus)})`,
    );

    // Selecting another legal response updates the primary button label.
    await page.getByTestId("response-option-flash").click();
    const primaryAfterSelect = (await page.getByTestId("response-primary").textContent())?.trim();
    expect(
      primaryAfterSelect?.includes("Respond with Flash"),
      `${option}: primary updates to Flash (${primaryAfterSelect})`,
    );
    await page.getByTestId("response-option-defy").click();
    const primaryBack = (await page.getByTestId("response-primary").textContent())?.trim();
    expect(primaryBack?.includes("Respond with Defy"), `${option}: primary back to Defy`);

    // Focus trap: repeated Tab stays inside the dialog.
    let trapOk = true;
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => {
        const dialog = document.querySelector('[data-testid="response-dialog"]');
        return dialog ? dialog.contains(document.activeElement) : false;
      });
      if (!inside) trapOk = false;
    }
    expect(trapOk, `${option}: focus trap holds`);
    const focusReturned = await page.evaluate(() => ({
      testid: document.activeElement?.getAttribute("data-testid") || "",
      isPass: document.activeElement?.getAttribute("data-testid") === "response-pass",
    }));
    expect(!focusReturned.isPass, `${option}: trap never lands on Pass as initial focus`);

    // Clicking the scrim never passes.
    await page.mouse.click(8, 8);
    const stayAfterScrim = (await page.getByTestId("match-table").getAttribute("data-state")) || "";
    expect(stayAfterScrim === "response", `${option}: scrim click stays in response`);

    // Minimize and reopen without passing.
    await page.getByTestId("response-minimize").click();
    const minimizedState = await page.getByTestId("match-table").getAttribute("data-state");
    const pillVisible = await page.getByTestId("response-pill").isVisible();
    const pillFocused = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || "",
    );
    const modalGone = (await page.getByTestId("response-dialog").count()) === 0;
    expect(minimizedState === "minimized", `${option}: minimize sets minimized`);
    expect(pillVisible, `${option}: reopen pill visible`);
    expect(pillFocused === "response-pill", `${option}: focus moves to pill`);
    expect(modalGone, `${option}: dialog closed when minimized`);
    await page.getByTestId("response-pill").click();
    const reopened = await page.getByTestId("response-dialog").isVisible();
    const reopenFocus = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || "",
    );
    expect(reopened, `${option}: pill reopens dialog`);
    expect(reopenFocus === "response-option-defy", `${option}: reopen focuses Defy`);

    // Escape minimizes, not passes; focus returns to the pill.
    await page.keyboard.press("Escape");
    const afterEscape = await page.getByTestId("match-table").getAttribute("data-state");
    const escapeFocus = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || "",
    );
    expect(afterEscape === "minimized", `${option}: Escape minimizes`);
    expect(escapeFocus === "response-pill", `${option}: Escape focus to pill`);
    await page.getByTestId("response-pill").click();

    // Pass flow: A/C pass immediately; B asks for confirmation first.
    await page.getByTestId("response-pass").click();
    let passFlow;
    if (option === "b") {
      const confirmVisible = await page.getByTestId("response-dialog").isVisible();
      const confirmTitle = (await page.locator(".response-guard-title").textContent())?.trim();
      const confirmFocus = await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") || "",
      );
      expect(confirmVisible, "b: pass confirm visible");
      expect(confirmTitle === "Let Gust resolve?", `b: confirm title (${confirmTitle})`);
      expect(confirmFocus === "response-keep", `b: confirm focuses Keep responding`);
      await page.getByTestId("response-keep").click();
      const backToResponse = await page.getByTestId("match-table").getAttribute("data-state");
      expect(backToResponse === "response", "b: Keep responding returns to response");
      await page.getByTestId("response-pass").click();
      await page.getByTestId("response-pass-anyway").click();
      passFlow = "confirm-then-pass";
    } else {
      passFlow = "direct-pass";
    }
    const afterPass = await page.getByTestId("match-table").getAttribute("data-state");
    const dialogAfterPass = await page.getByTestId("response-dialog").count();
    expect(afterPass === "passed", `${option}: pass resolves state (${afterPass})`);
    expect(dialogAfterPass === 0, `${option}: dialog gone after pass`);

    // Respond with Defy plays the card and closes the modal.
    await page.goto(`${base}?state=response`);
    await settle(page);
    await page.getByTestId("response-primary").click();
    const afterRespond = await page.getByTestId("match-table").getAttribute("data-state");
    const dialogAfterRespond = await page.getByTestId("response-dialog").count();
    const chainAfterRespond = (await page.getByTestId("chain-panel").textContent()) || "";
    const logAfterRespond = (await page.getByTestId("log-section").textContent()) || "";
    expect(afterRespond === "responded", `${option}: respond sets responded`);
    expect(dialogAfterRespond === 0, `${option}: dialog gone after respond`);
    expect(chainAfterRespond.includes("Defy"), `${option}: chain shows Defy`);
    expect(logAfterRespond.includes("You played Defy on Gust"), `${option}: log records Defy`);

    // Reconnect state: actions disabled and explained; timer paused.
    await page.goto(`${base}?state=reconnect`);
    await settle(page);
    const reconnectVisible = await page.getByTestId("response-dialog").isVisible();
    const reconnectPrimaryDisabled = await page.getByTestId("response-primary").isDisabled();
    const reconnectPassDisabled = await page.getByTestId("response-pass").isDisabled();
    const reconnectText = (await page.locator(".response-reconnect").textContent()) || "";
    const reconnectTimer = await page.getByTestId("response-timer").getAttribute("aria-label");
    expect(reconnectVisible, `${option}: reconnect keeps dialog visible`);
    expect(reconnectPrimaryDisabled, `${option}: reconnect primary disabled`);
    expect(reconnectPassDisabled, `${option}: reconnect pass disabled`);
    expect(reconnectText.includes("Reconnecting"), `${option}: reconnect copy`);
    expect(
      reconnectTimer === "Timer paused",
      `${option}: reconnect timer paused (${reconnectTimer})`,
    );

    // No-timer copy.
    await page.goto(`${base}?state=response-notimer`);
    await settle(page);
    const noTimerText = (await page.getByTestId("response-timer").textContent())?.trim();
    expect(noTimerText === "No timer", `${option}: no-timer chip (${noTimerText})`);

    // No response and own action never open the modal or the pill.
    await page.goto(`${base}?state=no-response`);
    await settle(page);
    const noResponseDialog = await page.getByTestId("response-dialog").count();
    const noResponsePill = await page.getByTestId("response-pill").count();
    const noResponseAction = (await page.getByTestId("primary-action").textContent())?.trim();
    const noResponseNote = (await page.getByTestId("chain-panel").textContent()) || "";
    expect(noResponseDialog === 0, `${option}: no dialog without legal response`);
    expect(noResponsePill === 0, `${option}: no pill without legal response`);
    expect(noResponseAction === "Resolve", `${option}: existing Resolve stays when no response`);
    expect(noResponseNote.includes("No legal response"), `${option}: no-response note`);

    await page.goto(`${base}?state=own-action`);
    await settle(page);
    const ownDialog = await page.getByTestId("response-dialog").count();
    const ownPill = await page.getByTestId("response-pill").count();
    const ownHeader = (await page.getByTestId("header-status").textContent()) || "";
    const ownChain = (await page.getByTestId("chain-panel").textContent()) || "";
    expect(ownDialog === 0, `${option}: no dialog on own action`);
    expect(ownPill === 0, `${option}: no pill on own action`);
    expect(ownHeader.includes("Waiting for Bia"), `${option}: own action waiting copy`);
    expect(ownChain.includes("Controller: You"), `${option}: own action chain controller`);
    expect(!ownChain.includes("Respond…"), `${option}: own action has no Respond button`);

    results[option] = {
      dialogVisible,
      roleDialog,
      ariaModal,
      title: title?.trim(),
      initialFocus,
      primaryAfterSelect,
      primaryBack,
      trapOk,
      focusReturned,
      stayAfterScrim,
      minimizedState,
      pillVisible,
      pillFocused,
      modalGone,
      reopened,
      reopenFocus,
      afterEscape,
      escapeFocus,
      passFlow,
      afterPass,
      dialogAfterPass,
      afterRespond,
      dialogAfterRespond,
      reconnectVisible,
      reconnectPrimaryDisabled,
      reconnectPassDisabled,
      reconnectText: reconnectText.trim(),
      reconnectTimer,
      noTimerText,
      noResponseDialog,
      noResponsePill,
      noResponseAction,
      ownDialog,
      ownPill,
    };
  }
  await context.close();
  return { results, errors, problems };
}

async function verifyReducedMotion(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const results = {};
  const measure = () =>
    page.evaluate(() => {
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
      return { dialog: pick(".response-dialog"), layer: pick(".response-layer") };
    });
  for (const option of OPTIONS) {
    const base = pathToFileURL(join(mockups, `option-${option}.html`)).href;
    await page.goto(`${base}?state=response`);
    await page.waitForTimeout(120);
    results[option] = await measure();
  }
  await context.close();
  return results;
}

async function verifyLightThemeContrast(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const results = {};
  for (const option of OPTIONS) {
    await page.goto(urlFor(option, "response", "&theme=light"));
    await settle(page);
    const audit = await auditPage(page);
    results[option] = {
      minContrast: audit.contrast.min,
      contrastFailures: audit.contrast.failures,
      overflow: audit.scroll.overflowX || audit.scroll.overflowY,
      modalFit: audit.modalFit,
    };
  }
  await context.close();
  return results;
}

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
      for (const shot of shotsFor(option)) {
        const context = await browser.newContext({
          viewport: { width: shot.width, height: shot.height },
          deviceScaleFactor: 1,
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        const extra = shot.theme ? `&theme=${shot.theme}` : "";
        await page.goto(urlFor(option, shot.state, extra));
        await settle(page);
        const auditData = await auditPage(page);
        const shotName = shot.suffix || shot.state;
        const rel = `option-${option}/${shot.viewport}-${shotName}.png`;
        await page.screenshot({ path: join(screenshotsDir, rel) });
        const aria = await page.locator("body").ariaSnapshot();
        await writeFile(
          join(ariaDir, `option-${option}-${shot.viewport}-${shotName}.txt`),
          aria,
          "utf8",
        );
        audit.screenshots.push({
          option,
          viewport: shot.viewport,
          width: shot.width,
          height: shot.height,
          state: shot.state,
          theme: shot.theme || "dark",
          file: `screenshots/${rel}`,
          ariaFile: `evidence/aria/option-${option}-${shot.viewport}-${shotName}.txt`,
        });
        audit.pages.push({
          option,
          viewport: shot.viewport,
          state: shot.state,
          shot: shotName,
          theme: shot.theme || "dark",
          errors,
          ...auditData,
        });
        await context.close();
      }
    }
    audit.interactions = await verifyInteractions(browser);
    audit.reducedMotion = await verifyReducedMotion(browser);
    audit.lightTheme = await verifyLightThemeContrast(browser);
  } finally {
    await browser.close();
  }
  await writeFile(join(evidenceDir, "audit.json"), JSON.stringify(audit, null, 2), "utf8");

  const problems = [];
  for (const pageAudit of audit.pages) {
    const key = `${pageAudit.option}/${pageAudit.viewport}/${pageAudit.shot}`;
    if (pageAudit.errors.length)
      problems.push(`${key}: page errors ${pageAudit.errors.join(" | ")}`);
    if (pageAudit.scroll.overflowX || pageAudit.scroll.overflowY) {
      problems.push(`${key}: scroll overflow ${JSON.stringify(pageAudit.scroll)}`);
    }
    if (pageAudit.smallTargets.length) {
      problems.push(
        `${key}: small targets ${pageAudit.smallTargets.map((t) => `${t.label || t.tag} ${t.rect.width}x${t.rect.height}`).join(", ")}`,
      );
    }
    if (pageAudit.clipped.length) {
      problems.push(
        `${key}: clipped text ${pageAudit.clipped.map((c) => `${c.className || c.tag}:${c.text}`).join(" | ")}`,
      );
    }
    if (pageAudit.outOfBounds.length) {
      problems.push(
        `${key}: out of bounds ${pageAudit.outOfBounds.map((c) => `${c.className || c.tag}:${c.text}`).join(" | ")}`,
      );
    }
    if (pageAudit.overlaps.length) {
      problems.push(
        `${key}: surfaces overlap protected elements ${pageAudit.overlaps.map((o) => `${o.surface} x ${o.other}`).join(" | ")}`,
      );
    }
    if (pageAudit.modalFit) {
      const fit = pageAudit.modalFit;
      if (!fit.inViewport) problems.push(`${key}: modal off viewport ${JSON.stringify(fit.rect)}`);
      if (!fit.noHorizontalOverflow) problems.push(`${key}: modal horizontal overflow`);
      if (!fit.noVerticalOverflow)
        problems.push(`${key}: modal vertical overflow ${fit.scrollHeight}>${fit.clientHeight}`);
      if (fit.bodyOverflow && fit.bodyOverflow.scrollHeight > fit.bodyOverflow.clientHeight + 2) {
        problems.push(`${key}: modal body overflow ${JSON.stringify(fit.bodyOverflow)}`);
      }
      if (
        (pageAudit.option === "a" || pageAudit.option === "b") &&
        Math.abs(fit.centerDeltaX) > 2
      ) {
        problems.push(`${key}: modal not centered (delta ${fit.centerDeltaX})`);
      }
      if (
        pageAudit.option === "c" &&
        pageAudit.viewport !== "mobile-390" &&
        Math.abs(fit.centerDeltaX) > 2
      ) {
        problems.push(`${key}: sheet not centered (delta ${fit.centerDeltaX})`);
      }
    }
    if (pageAudit.dialogs.length > 0) {
      const dialog = pageAudit.dialogs[0];
      if (dialog.role !== "dialog" || dialog.ariaModal !== "true") {
        problems.push(`${key}: dialog semantics ${JSON.stringify(dialog)}`);
      }
      if (!dialog.ariaLabelledby) problems.push(`${key}: dialog missing aria-labelledby`);
      if (pageAudit.matchRootAriaHidden !== "true") {
        problems.push(`${key}: background not aria-hidden while modal open`);
      }
    }
    if (pageAudit.passCheck) {
      const pass = pageAudit.passCheck;
      if (!pass.text.startsWith("Pass")) problems.push(`${key}: pass label ${pass.text}`);
      if (pass.text.trim() === "Resolve") problems.push(`${key}: pass still labeled Resolve`);
      if (pass.backgroundColor !== "rgba(0, 0, 0, 0)") {
        problems.push(`${key}: pass not secondary (${pass.backgroundColor})`);
      }
      if (pass.primaryText && !pass.primaryText.match(/Respond with|Keep responding/)) {
        problems.push(`${key}: primary label ${pass.primaryText}`);
      }
      if (pass.gapToPrimary !== null && pass.gapToPrimary < 4) {
        problems.push(`${key}: pass/primary gap ${pass.gapToPrimary}`);
      }
    }
    if (pageAudit.buttonOverlaps.length) {
      problems.push(`${key}: button overlaps ${JSON.stringify(pageAudit.buttonOverlaps)}`);
    }
    if (pageAudit.contrast.failures.length) {
      problems.push(
        `${key}: contrast failures ${pageAudit.contrast.failures.map((c) => `${c.className || c.tag} ${c.ratio}<${c.required} (${c.text})`).join(" | ")}`,
      );
    }
    if (pageAudit.state === "response" && pageAudit.theme === "dark") {
      if (!pageAudit.modalOpen) problems.push(`${key}: response state should show modal`);
    }
    if (pageAudit.state === "reconnect") {
      const disabled = pageAudit.surfaces[".response-primary"]?.disabled;
      if (!disabled) problems.push(`${key}: reconnect primary should be disabled`);
    }
    if (pageAudit.state === "no-response" && pageAudit.modalOpen) {
      problems.push(`${key}: no-response opened modal`);
    }
    if (pageAudit.state === "own-action" && pageAudit.modalOpen) {
      problems.push(`${key}: own-action opened modal`);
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
  for (const option of OPTIONS) {
    const light = audit.lightTheme[option];
    if (light.overflow) problems.push(`light/${option}: overflow`);
    if (light.contrastFailures.length) {
      problems.push(
        `light/${option}: contrast failures ${light.contrastFailures.map((c) => `${c.className || c.tag} ${c.ratio}<${c.required}`).join(" | ")}`,
      );
    }
  }
  const summary = {
    screenshots: audit.screenshots.length,
    auditedPages: audit.pages.length,
    problems,
  };
  await writeFile(join(evidenceDir, "summary.json"), JSON.stringify(summary, null, 32), "utf8");
  console.log(JSON.stringify(summary, null, 22));
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
