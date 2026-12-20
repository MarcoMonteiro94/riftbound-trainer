#!/usr/bin/env node
// Capture proposal screenshots + text evidence for issue #983.
// Run with: node factory/proposals/focus-cue/tools/capture.mjs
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
const SHOTS = [
  { viewport: "desktop-1440", width: 1440, height: 900, state: "priority" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "decision" },
  { viewport: "desktop-1440", width: 1440, height: 900, state: "waiting" },
  { viewport: "mobile-390", width: 390, height: 844, state: "priority" },
  { viewport: "mobile-390", width: 390, height: 844, state: "decision" },
  { viewport: "landscape-844", width: 844, height: 390, state: "priority" },
  { viewport: "landscape-844", width: 844, height: 390, state: "decision" },
];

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
    const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220);

    // 1. Page overflow.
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

    // 2. Interactive targets (< 44px is a finding).
    const targets = Array.from(
      document.querySelectorAll(
        'button, a[href], input, select, textarea, [role="button"], [role="switch"]',
      ),
    )
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute("data-testid") || el.getAttribute("data-testcue") || "",
        label:
          el.getAttribute("aria-label") ||
          el.getAttribute("data-testid") ||
          textOf(el).slice(0, 48) ||
          el.id ||
          "",
        rect: rectOf(el),
        disabled: el.hasAttribute("disabled"),
      }));
    const smallTargets = targets.filter((t) => t.rect.width < 44 - eps || t.rect.height < 44 - eps);

    // 3. Key cue surfaces: bounding box, computed style, text.
    const selectors = [
      ".header",
      ".header-status",
      ".focus-rail",
      ".spotlight-chip",
      ".ledger-status",
      ".focus-hero",
      ".ledger-panel",
      ".decision-alert",
      ".decision-card",
      ".decision-sheet",
      ".action-btn",
      ".decision-confirm",
      ".plate[data-active='true']",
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
        ariaLive: el.getAttribute("aria-live"),
        ariaHidden: el.getAttribute("aria-hidden"),
        animationName: style.animationName,
        overflow: style.overflow,
      };
    }

    // 4. Clipped text / out-of-bounds text in cue surfaces.
    const cueContainers = Array.from(
      document.querySelectorAll(
        ".focus-rail, .spotlight-chip, .ledger-status, .ledger-panel, .focus-hero, .decision-alert, .decision-card, .decision-sheet, .action-btn, .decision-confirm, .plate",
      ),
    ).filter(visible);
    const clipped = [];
    const outOfBounds = [];
    const seen = new Set();
    for (const container of cueContainers) {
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

    // 5. Contrast AA for text in cue surfaces + header.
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
        ".focus-rail, .spotlight-chip, .ledger-status, .ledger-panel, .focus-hero, .decision-alert, .decision-card, .decision-sheet, .action-btn, .decision-confirm, .plate, .header, .score, .source",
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

    // 5b. New cue surfaces never cover cards, controls or leave the viewport.
    const cueSurfaceSelectors = [
      ".focus-rail",
      ".spotlight-chip",
      ".ledger-status",
      ".focus-hero",
      ".ledger-panel",
      ".decision-alert",
      ".decision-card",
      ".decision-sheet",
      ".action-btn",
      ".decision-confirm",
      ".plate[data-active='true']",
    ];
    const protectedSelectors = [
      ".card-art",
      ".hand-card",
      ".bf",
      ".header .back",
      ".header .icon-btn",
      ".rail-btn",
      ".decision-option",
    ];
    const cueSurfaces = cueSurfaceSelectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter(visible);
    const protectedEls = protectedSelectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter(visible);
    const overlaps = [];
    const offViewport = [];
    const intersects = (a, b) => {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return width > 2 && height > 2;
    };
    for (const surface of cueSurfaces) {
      const inSheet = surface.closest(".decision-sheet") !== null;
      const isSheet = surface.classList.contains("decision-sheet");
      const sRect = surface.getBoundingClientRect();
      if (
        sRect.left < -1 ||
        sRect.top < -1 ||
        sRect.right > window.innerWidth + 1 ||
        sRect.bottom > window.innerHeight + 1
      ) {
        offViewport.push({
          selector: surface.className,
          text: textOf(surface),
          rect: rectOf(surface),
        });
      }
      for (const other of protectedEls) {
        if (surface.contains(other) || other.contains(surface)) continue;
        const otherInSheet = other.closest(".decision-sheet") !== null;
        if ((inSheet || isSheet) !== otherInSheet) {
          const surfaceInField = surface.closest(".field") !== null;
          const otherInField = other.closest(".field") !== null;
          if (surfaceInField || otherInField) continue;
        }
        const oRect = other.getBoundingClientRect();
        if (intersects(sRect, oRect)) {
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

    // 6. Live regions + dialogs.
    const liveRegions = Array.from(
      document.querySelectorAll('[aria-live], [role="status"], [role="alert"], dialog[open]'),
    )
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role"),
        ariaLive: el.getAttribute("aria-live"),
        ariaAtomic: el.getAttribute("aria-atomic"),
        ariaLabel: el.getAttribute("aria-label"),
        testid: el.getAttribute("data-testid") || "",
        text: textOf(el).slice(0, 160),
      }));

    return {
      scroll,
      targetsCount: targets.length,
      targets,
      smallTargets,
      surfaces,
      clipped,
      outOfBounds,
      overlaps,
      offViewport,
      contrast: {
        checked: contrastChecked.length,
        min: contrastChecked.length ? Math.min(...contrastChecked.map((item) => item.ratio)) : null,
        failures: contrastFailures,
      },
      liveRegions,
      ariaSnapshotSource: {
        headerStatus: textOf(
          document.querySelector('[data-testid="header-status"]') || document.body,
        ),
        cueStatus:
          textOf(
            document.querySelector(
              '[data-testid="focus-rail"], [data-testid="cue-live"], .spotlight-chip, .ledger-status',
            ) || document.body,
          ) || "",
      },
    };
  });
}

async function verifyInteractions(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const results = {};
  for (const option of OPTIONS) {
    await page.goto(urlFor(option, "priority"));
    await settle(page);
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();
    await settle(page);
    await page.getByTestId("cue-settings-toggle").click();
    const dialogOpen = await page.locator("#sound-dialog").evaluate((el) => el.open);
    const initialChecked = await page.getByTestId("cue-toggle").getAttribute("aria-checked");
    await page.getByTestId("cue-toggle").click();
    const disabledStored = await page.evaluate(() =>
      window.localStorage.getItem("riftbound.cues.enabled"),
    );
    await page.getByTestId("cue-toggle").click();
    const enabledStored = await page.evaluate(() =>
      window.localStorage.getItem("riftbound.cues.enabled"),
    );
    await page.getByTestId("cue-volume").evaluate((el) => {
      el.value = "70";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const volumeStored = await page.evaluate(() =>
      window.localStorage.getItem("riftbound.cues.volume"),
    );
    const volumeOutput = await page.getByTestId("cue-volume-output").textContent();
    const audioStatus = await page.getByTestId("audio-status").textContent();
    await page.locator('[data-test-cue="your-decision"]').click();
    const afterTestCue = await page.getByTestId("cue-last").textContent();
    const lastCueDataset = await page.getByTestId("match-table").getAttribute("data-last-cue");
    await page.locator('[data-close-dialog="sound-dialog"]').click();
    const dialogClosed = await page.locator("#sound-dialog").evaluate((el) => !el.open);
    // Reload and verify persistence survives.
    await page.reload();
    await settle(page);
    await page.getByTestId("cue-settings-toggle").click();
    const persistedChecked = await page.getByTestId("cue-toggle").getAttribute("aria-checked");
    const persistedVolume = await page.getByTestId("cue-volume").inputValue();
    await page.locator('[data-close-dialog="sound-dialog"]').click();
    await page.getByTestId("primary-action").click();
    const afterAction = await page.getByTestId("match-table").getAttribute("data-last-cue");
    results[option] = {
      dialogOpen,
      initialChecked,
      disabledStored,
      enabledStored,
      volumeStored,
      volumeOutput,
      audioStatus,
      afterTestCue,
      lastCueDataset,
      dialogClosed,
      persistedChecked,
      persistedVolume,
      afterAction,
    };
  }
  await context.close();
  return { results, errors };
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
      return {
        focusRail: pick(".focus-rail"),
        action: pick(".action-btn"),
        decisionConfirm: pick(".decision-confirm"),
        plate: pick(".plate[data-active='true']"),
      };
    });
  for (const option of OPTIONS) {
    const base = pathToFileURL(join(mockups, `option-${option}.html`)).href;
    await page.goto(`${base}?state=priority`);
    await page.waitForTimeout(120);
    const priority = await measure();
    await page.goto(`${base}?state=decision`);
    await page.waitForTimeout(120);
    const decision = await measure();
    results[option] = { priority, decision };
  }
  await context.close();
  return results;
}

async function verifyLightThemeContrast(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const results = {};
  for (const option of OPTIONS) {
    await page.goto(urlFor(option, "decision", "&theme=light"));
    await settle(page);
    const audit = await auditPage(page);
    results[option] = {
      minContrast: audit.contrast.min,
      contrastFailures: audit.contrast.failures,
      overflow: audit.scroll.overflowX || audit.scroll.overflowY,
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
      for (const shot of SHOTS) {
        const context = await browser.newContext({
          viewport: { width: shot.width, height: shot.height },
          deviceScaleFactor: 1,
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        await page.goto(urlFor(option, shot.state));
        await settle(page);
        const auditData = await auditPage(page);
        const rel = `option-${option}/${shot.viewport}-${shot.state}.png`;
        await page.screenshot({ path: join(screenshotsDir, rel) });
        const aria = await page.locator("body").ariaSnapshot();
        await writeFile(
          join(ariaDir, `option-${option}-${shot.viewport}-${shot.state}.txt`),
          aria,
          "utf8",
        );
        audit.screenshots.push({
          option,
          viewport: shot.viewport,
          width: shot.width,
          height: shot.height,
          state: shot.state,
          file: `screenshots/${rel}`,
          ariaFile: `evidence/aria/option-${option}-${shot.viewport}-${shot.state}.txt`,
        });
        audit.pages.push({
          option,
          viewport: shot.viewport,
          state: shot.state,
          errors,
          ...auditData,
        });
        if (shot.viewport === "desktop-1440" && shot.state === "priority") {
          await page.getByTestId("cue-settings-toggle").click();
          await page.waitForTimeout(200);
          const settingsRel = `option-${option}/desktop-1440-sound-settings.png`;
          await page.screenshot({ path: join(screenshotsDir, settingsRel) });
          audit.screenshots.push({
            option,
            viewport: "desktop-1440",
            width: shot.width,
            height: shot.height,
            state: "sound-settings",
            file: `screenshots/${settingsRel}`,
          });
        }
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
    const key = `${pageAudit.option}/${pageAudit.viewport}/${pageAudit.state}`;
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
        `${key}: cue surfaces overlap protected elements ${pageAudit.overlaps.map((o) => `${o.surface} x ${o.other}`).join(" | ")}`,
      );
    }
    if (pageAudit.offViewport.length) {
      problems.push(
        `${key}: cue surfaces off viewport ${pageAudit.offViewport.map((o) => `${o.selector}:${o.text}`).join(" | ")}`,
      );
    }
    if (pageAudit.contrast.failures.length) {
      problems.push(
        `${key}: contrast failures ${pageAudit.contrast.failures.map((c) => `${c.className || c.tag} ${c.ratio}<${c.required} (${c.text})`).join(" | ")}`,
      );
    }
  }
  if (audit.interactions.errors.length) {
    problems.push(`interactions: page errors ${audit.interactions.errors.join(" | ")}`);
  }
  for (const option of OPTIONS) {
    const motion = audit.reducedMotion[option];
    const entries = [
      ...Object.entries(motion.priority).map(([name, value]) => [`priority.${name}`, value]),
      ...Object.entries(motion.decision).map(([name, value]) => [`decision.${name}`, value]),
    ];
    for (const [name, value] of entries) {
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
