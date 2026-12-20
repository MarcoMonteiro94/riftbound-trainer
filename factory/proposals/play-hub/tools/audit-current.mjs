#!/usr/bin/env node
// Baseline audit of the current /online hub (issue #996, craft study only).
// Run against a dev/prod server:
//   CURRENT_BASE_URL=http://localhost:3210 node factory/proposals/play-hub/tools/audit-current.mjs
// Screenshots are for human review; this script never reads them back.

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { format as prettierFormat } from "prettier";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const proposal = resolve(here, "..");
const auditDir = join(proposal, "audit");
const baseUrl = process.env.CURRENT_BASE_URL ?? "http://localhost:3210";

const VIEWPORTS = [
  ["desktop-1440", 1440, 900],
  ["mobile-390", 390, 844],
  ["landscape-844", 844, 390],
];

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 700))]))
    .catch(() => {});
  await page.waitForTimeout(250);
}

async function measure(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const root = document.documentElement;
    const targets = Array.from(
      document.querySelectorAll("button, a[href], input, select, textarea"),
    )
      .filter(visible)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute("data-testid") || "",
          label: (
            el.getAttribute("aria-label") ||
            el.textContent ||
            el.getAttribute("placeholder") ||
            ""
          )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 48),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      });
    const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
      .filter(visible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: el.textContent.replace(/\s+/g, " ").trim(),
      }));
    const live = Array.from(
      document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="timer"]'),
    )
      .filter(visible)
      .map((el) => ({
        role: el.getAttribute("role"),
        live: el.getAttribute("aria-live"),
        testid: el.getAttribute("data-testid") || "",
        text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 160),
      }));
    const hub = document.querySelector("main");
    const hubRect = hub ? hub.getBoundingClientRect() : null;
    const footer = document.querySelector('[data-testid="site-footer"]');
    const footerRect = footer ? footer.getBoundingClientRect() : null;
    const quickMatch = document.querySelector('[data-testid="quick-match"]');
    const quickMatchRect = quickMatch ? quickMatch.getBoundingClientRect() : null;
    return {
      scroll: {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: root.scrollWidth,
        scrollHeight: root.scrollHeight,
        overflowX: root.scrollWidth > window.innerWidth + 1,
        overflowY: root.scrollHeight > window.innerHeight + 1,
      },
      interactiveTargets: targets.length,
      smallTargets: targets.filter((t) => t.width < 43.25 || t.height < 43.25),
      headings,
      liveRegions: live,
      hubTop: hubRect ? Math.round(hubRect.top) : null,
      hubHeight: hubRect ? Math.round(hubRect.height) : null,
      quickMatchTop: quickMatchRect ? Math.round(quickMatchRect.top) : null,
      quickMatchBelowFold:
        quickMatchRect !== null && quickMatchRect.bottom > window.innerHeight + 1,
      footerTop: footerRect ? Math.round(footerRect.top) : null,
      hasRanked: /\branked\b/i.test(document.body.textContent || ""),
      hasAccountChip: /\bguest\b/i.test(document.body.textContent || ""),
      hubText: (hub?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 900),
    };
  });
}

const browser = await chromium.launch();
await mkdir(auditDir, { recursive: true });
const report = [];
try {
  for (const [name, width, height] of VIEWPORTS) {
    for (const theme of ["dark", "light"]) {
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addInitScript((value) => {
        try {
          localStorage.setItem("riftbound.theme", value);
        } catch {}
      }, theme);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.goto(`${baseUrl}/online`, { waitUntil: "networkidle" }).catch(() => {});
      await settle(page);
      const initial = await measure(page);
      await page.screenshot({
        path: join(auditDir, `${name}-${theme}.png`),
        fullPage: true,
      });
      const quickMatch = page.getByTestId("quick-match");
      if ((await quickMatch.count()) > 0) {
        await quickMatch.click();
        await page.waitForTimeout(1400);
      }
      const afterClick = await page.evaluate(() => ({
        error:
          document.querySelector('[data-testid="quick-match-error"]')?.textContent?.trim() || null,
        waiting:
          document.querySelector('[data-testid="quick-match-waiting"]')?.textContent?.trim() ||
          null,
        cancel: document.querySelector('[data-testid="quick-match-cancel"]') !== null,
        hasTimer: document.querySelector('[role="timer"], [data-testid*="elapsed"]') !== null,
      }));
      if (theme === "dark") {
        await page.screenshot({
          path: join(auditDir, `${name}-quickmatch.png`),
          fullPage: true,
        });
      }
      report.push({
        viewport: name,
        width,
        height,
        theme,
        errors,
        ...initial,
        quickMatchAfterClick: afterClick,
      });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(
  join(auditDir, "current-audit.json"),
  await prettierFormat(JSON.stringify(report, null, 2), { parser: "json" }),
  "utf8",
);
console.log(
  JSON.stringify(
    report.map((entry) => ({
      viewport: entry.viewport,
      theme: entry.theme,
      scrollHeight: entry.scroll.scrollHeight,
      innerHeight: entry.scroll.innerHeight,
      overflowX: entry.scroll.overflowX,
      smallTargets: entry.smallTargets.length,
      quickMatchTop: entry.quickMatchTop,
      quickMatchBelowFold: entry.quickMatchBelowFold,
      headings: entry.headings.map((h) => h.text),
      liveRegions: entry.liveRegions.length,
      hasRanked: entry.hasRanked,
      hasTimer: entry.quickMatchAfterClick.hasTimer,
      error: entry.quickMatchAfterClick.error,
    })),
    null,
    2,
  ),
);
