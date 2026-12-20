/**
 * E2E #1029: the match shell stays put through real actions and conditional
 * status bars. The board, hand, opponent band, panel, header and Leave keep
 * the same bounding boxes (Δ≈0), no shell layout-shift fires, the page never
 * scrolls, and the offline banner floats without moving the table.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

const SEED = 1;

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone-390", width: 390, height: 844 },
  { name: "phone-360", width: 360, height: 740 },
  { name: "landscape", width: 844, height: 390 },
] as const;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const SHELL: ReadonlyArray<readonly [string, string]> = [
  ["table", '[data-testid="match-table"]'],
  ["field", '[data-area="field"]'],
  ["board", '[data-testid="table"]'],
  ["hand", '[data-area="hand"]'],
  ["opponent", '[data-area="opponent"]'],
  ["panel", '[data-area="panel"]'],
  ["header", '[data-testid="match-header"]'],
  ["rail", '[data-testid="board-rail"]'],
  ["leave", '[data-testid="board-leave"]'],
];

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function installShiftRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as Window & { __rbShifts?: unknown[] };
    holder.__rbShifts = [];
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) holder.__rbShifts!.push(entry);
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // layout-shift not supported: bbox assertions still cover stability
    }
  });
}

async function resetShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as Window & { __rbShifts?: unknown[] }).__rbShifts = [];
  });
}

/** Layout shifts outside the changing hand/toasts/board content (shell shifts). */
async function shellShift(page: Page): Promise<{ total: number; top: string[] }> {
  return page.evaluate(() => {
    const holder = window as Window & { __rbShifts?: unknown[] };
    const entries = (holder.__rbShifts ?? []) as Array<{
      hadRecentInput?: boolean;
      value?: number;
      sources?: Array<{ node?: Node | null }>;
    }>;
    const ignored =
      '[data-testid="match-toasts"], [data-testid="onboarding-tip-chip"], ' +
      '[data-testid="onboarding-tip"], [data-testid="card-preview"], [role="dialog"]';
    const contentRoots = [
      document.querySelector('[data-area="hand"]'),
      document.querySelector('[data-testid="table"]'),
      document.querySelector('[data-area="panel"]'),
    ].filter((root): root is Element => root !== null);
    const isContent = (el: Element) =>
      el.closest(ignored) !== null || contentRoots.some((root) => root !== el && root.contains(el));
    let total = 0;
    const top: string[] = [];
    for (const entry of entries) {
      if (entry.hadRecentInput === true) continue;
      const sources = entry.sources ?? [];
      const elements = sources
        .map((source) => source.node)
        .filter(
          (node): node is Element => node !== null && node !== undefined && node.nodeType === 1,
        );
      const shell = elements.length === 0 ? true : elements.some((element) => !isContent(element));
      if (!shell) continue;
      total += entry.value ?? 0;
      if (top.length < 4) {
        const names = sources.map((source) => {
          const node = source.node as Element | null | undefined;
          if (node === null || node === undefined) return "null";
          return `${node.nodeName}.${node.getAttribute?.("data-testid") ?? node.getAttribute?.("data-area") ?? ""}`;
        });
        top.push(`${(entry.value ?? 0).toFixed(4)} ${names.join(",")}`);
      }
    }
    return { total: +total.toFixed(4), top };
  });
}

async function shellBoxes(page: Page): Promise<Record<string, Box | null>> {
  return page.evaluate(
    (entries) => {
      const result: Record<string, { x: number; y: number; w: number; h: number } | null> = {};
      for (const [name, selector] of entries) {
        const element = document.querySelector(selector);
        if (element === null) {
          result[name] = null;
          continue;
        }
        const rect = element.getBoundingClientRect();
        result[name] = {
          x: +rect.x.toFixed(2),
          y: +rect.y.toFixed(2),
          w: +rect.width.toFixed(2),
          h: +rect.height.toFixed(2),
        };
      }
      return result;
    },
    SHELL as unknown as Array<[string, string]>,
  );
}

function expectBoxesStable(
  before: Record<string, Box | null>,
  after: Record<string, Box | null>,
  label: string,
): void {
  for (const [name] of SHELL) {
    const a = before[name];
    const b = after[name];
    if (a === null && b === null) continue;
    expect(a, `${label}: ${name} before`).not.toBeNull();
    expect(b, `${label}: ${name} after`).not.toBeNull();
    expect(Math.abs(b!.x - a!.x), `${label}: ${name} x Δ`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(b!.y - a!.y), `${label}: ${name} y Δ`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(b!.w - a!.w), `${label}: ${name} w Δ`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(b!.h - a!.h), `${label}: ${name} h Δ`).toBeLessThanOrEqual(1.5);
  }
}

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    sh: document.documentElement.scrollHeight,
    iw: window.innerWidth,
    ih: window.innerHeight,
  }));
  expect(metrics.sh, `${label}: vertical scroll`).toBeLessThanOrEqual(metrics.ih);
  expect(metrics.sw, `${label}: horizontal scroll`).toBeLessThanOrEqual(metrics.iw);
}

async function startPractice(page: Page, baseURL: string | undefined): Promise<void> {
  await page.goto(`${baseURL ?? ""}/practice?seed=${SEED}&vs=bot&setup=auto&first=p1`);
  await expect(page.getByTestId("match-table")).toBeVisible();
  for (let step = 0; step < 40; step += 1) {
    const pick = page.getByTestId("battlefield-pick");
    if (await visible(pick)) {
      await pick
        .locator("[data-battlefield-index]")
        .first()
        .click({ timeout: 1_000 })
        .catch(() => {});
    }
    const toss = page.getByTestId("turn-order-pick");
    if (await visible(toss)) {
      await toss
        .getByRole("button", { name: "Go first" })
        .click({ timeout: 1_000 })
        .catch(() => {});
    }
    const mulligan = page.getByTestId("mulligan");
    if (await visible(mulligan)) {
      await mulligan
        .getByRole("button", { name: "Keep hand" })
        .click({ timeout: 1_000 })
        .catch(() => {});
    }
    const ready = page.getByTestId("ready-to-start");
    if (await visible(ready)) {
      const start = ready.getByRole("button", { name: "Start game" });
      if (await visible(start)) await start.click({ timeout: 1_000 }).catch(() => {});
    }
    const playing = await page
      .locator('[data-testid="match-table"]')
      .getAttribute("data-status")
      .then((status) => status === "playing")
      .catch(() => false);
    const overlay =
      (await visible(pick)) ||
      (await visible(toss)) ||
      (await visible(mulligan)) ||
      (await visible(ready));
    if (playing && !overlay) break;
    await page.waitForTimeout(150);
  }
}

async function realAction(page: Page): Promise<string> {
  const sequence = await page.locator('[data-testid="match-table"]').getAttribute("data-seq");
  const readSequence = () => page.locator('[data-testid="match-table"]').getAttribute("data-seq");
  const changed = async (): Promise<boolean> => {
    for (let wait = 0; wait < 20; wait += 1) {
      if ((await readSequence()) !== sequence) return true;
      await page.waitForTimeout(200);
    }
    return false;
  };
  const cancelTargeting = async () => {
    const cancel = page.getByRole("button", { name: "Cancel", exact: true }).first();
    if (await visible(cancel)) {
      await cancel.click({ timeout: 1_000 }).catch(() => {});
      await page.waitForTimeout(150);
      return true;
    }
    return false;
  };

  let triedCard = false;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    if (await cancelTargeting()) continue;
    const handCard = triedCard
      ? null
      : page
          .locator(
            '[data-area="hand"] button[aria-label^="Select "]:not([disabled]), ' +
              '[data-area="hand"] [role="button"][aria-label^="Select "]:not([aria-disabled="true"])',
          )
          .first();
    if (handCard !== null && (await visible(handCard))) {
      triedCard = true;
      await handCard.click({ timeout: 1_000 }).catch(() => {});
      await page.waitForTimeout(120);
      const play = page.getByRole("button", { name: /^(Play here|Auto pay|Confirm play)/ }).first();
      if (await visible(play)) {
        if (await play.isEnabled().catch(() => false)) {
          await play.click({ timeout: 1_000 }).catch(() => {});
          if (await changed()) return "play-card";
          if (await cancelTargeting()) continue;
        }
      }
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(120);
      if (await cancelTargeting()) continue;
    }
    for (const candidate of [
      page.getByRole("button", { name: /^Pass Focus$/ }).first(),
      page.getByRole("button", { name: /^Confirm/ }).first(),
      page.getByRole("button", { name: /^Pass\b/ }).first(),
      page.getByRole("button", { name: /^Resolve/ }).first(),
      page.getByRole("button", { name: /^End turn$/i }).first(),
    ]) {
      if ((await visible(candidate)) && (await candidate.isEnabled().catch(() => false))) {
        const name = (await candidate.textContent().catch(() => ""))?.trim() ?? "action";
        await candidate.click({ timeout: 1_000 }).catch(() => {});
        if (await changed()) return name.toLowerCase();
      }
    }
    await page.waitForTimeout(400);
  }
  throw new Error("no legal practice action became available");
}

test("practice shell stays stable across actions and the offline banner (#1029)", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(180_000);
  await installShiftRecorder(page);
  await startPractice(page, baseURL);

  for (const viewport of VIEWPORTS) {
    const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(350);
    await resetShifts(page);
    await expectNoPageScroll(page, label);
    const baseline = await shellBoxes(page);

    for (let step = 0; step < 2; step += 1) {
      const action = await realAction(page);
      await page.waitForTimeout(1_200);
      await expectNoPageScroll(page, `${label} after ${action}`);
      const now = await shellBoxes(page);
      expectBoxesStable(baseline, now, `${label} after ${action}`);
      const shift = await shellShift(page);
      expect(
        shift.total,
        `${label}: shell layout-shift after ${action}: ${shift.top.join(" | ")}`,
      ).toBeLessThan(0.005);
    }

    // Offline/PWA banner: visible, modal-less, floating — never moves the table.
    await resetShifts(page);
    const beforeOffline = await shellBoxes(page);
    await page.context().setOffline(true);
    const banner = page.getByTestId("practice-offline-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Offline");
    await page.waitForTimeout(400);
    const offlineBox = await banner.boundingBox();
    expect(offlineBox, `${label}: offline banner bbox`).not.toBeNull();
    expect(offlineBox!.x).toBeGreaterThanOrEqual(-1);
    expect(offlineBox!.y).toBeGreaterThanOrEqual(-1);
    expect(offlineBox!.x + offlineBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(offlineBox!.y + offlineBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    expectBoxesStable(beforeOffline, await shellBoxes(page), `${label} offline banner`);
    const offlineShift = await shellShift(page);
    expect(
      offlineShift.total,
      `${label}: shell layout-shift with offline banner: ${offlineShift.top.join(" | ")}`,
    ).toBeLessThan(0.005);
    await expectNoPageScroll(page, `${label} offline`);
    await page.context().setOffline(false);
    await expect(banner).toHaveCount(0);
    await page.waitForTimeout(300);
    expectBoxesStable(beforeOffline, await shellBoxes(page), `${label} back online`);
  }
});
