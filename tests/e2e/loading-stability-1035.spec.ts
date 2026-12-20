/**
 * E2E #1035: the shell reserves the page height before content streams, so the
 * footer never paints inside the viewport and then gets pushed offscreen.
 * Measures CLS on `/`, `/play` and `/online` plus the reserved content box and
 * footer position in the four audit viewports.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STATE_PATH } from "./support/auth-state";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
  { name: "small", width: 360, height: 740 },
  { name: "landscape", width: 844, height: 390 },
] as const;

const ROUTES = [
  { path: "/", ready: "main" },
  { path: "/play", ready: '[data-testid="play-hub"]' },
  { path: "/online", ready: '[data-testid="online-hub"]' },
] as const;

async function prepareContext(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const store = { total: 0, entries: [] as unknown[] };
    (window as unknown as { __cls?: typeof store }).__cls = store;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as unknown as { value: number; hadRecentInput: boolean };
        if (shift.hadRecentInput) continue;
        store.total += shift.value;
        store.entries.push({ value: shift.value, startTime: entry.startTime });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

interface LayoutSnapshot {
  readonly cls: number;
  readonly innerHeight: number;
  readonly headerHeight: number;
  readonly contentHeight: number;
  readonly contentMinHeight: number;
  readonly footerTop: number;
}

async function measure(page: Page): Promise<LayoutSnapshot> {
  return page.evaluate(() => {
    const content = document.querySelector<HTMLElement>("#main-content")!;
    const footer = document.querySelector<HTMLElement>('[data-testid="site-footer"]')!;
    const header = document.querySelector<HTMLElement>('[data-testid="site-header"]')!;
    const contentBox = content.getBoundingClientRect();
    const footerBox = footer.getBoundingClientRect();
    const headerBox = header.getBoundingClientRect();
    const cls = (window as unknown as { __cls?: { total: number } }).__cls?.total ?? 0;
    return {
      cls,
      innerHeight: window.innerHeight,
      headerHeight: headerBox.height,
      contentHeight: contentBox.height,
      contentMinHeight: Number.parseFloat(getComputedStyle(content).minHeight) || 0,
      footerTop: footerBox.top,
    };
  });
}

test("shell routes reserve the viewport height and keep CLS at zero (#1035)", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "covers explicit viewports in one run");
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState: AUTH_STATE_PATH,
    });
    await prepareContext(context);
    try {
      const page = await context.newPage();
      for (const route of ROUTES) {
        await page.goto(route.path, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle");
        await page.waitForSelector(route.ready, { timeout: 10_000 });
        await page.waitForTimeout(400);
        const snapshot = await measure(page);
        const label = `${route.path} ${viewport.name}`;
        expect(snapshot.cls, `${label}: CLS`).toBeLessThan(0.01);
        expect(
          snapshot.contentMinHeight,
          `${label}: reserved content height`,
        ).toBeGreaterThanOrEqual(snapshot.innerHeight - snapshot.headerHeight - 1);
        expect(
          snapshot.footerTop,
          `${label}: footer starts below the first viewport`,
        ).toBeGreaterThanOrEqual(snapshot.innerHeight - 1);
      }
    } finally {
      await context.close();
    }
  }
});
