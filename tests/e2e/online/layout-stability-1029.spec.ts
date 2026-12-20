/**
 * E2E #1029 online: two players plus a spectator, real room at seed 7 through
 * the UI. Across 1440x900, 390x844, 360x740 and 844x390 a real action and an
 * opponent disconnect/reconnect never move the board, hand, opponent band,
 * panel, header, timer or Leave: shell bounding boxes stay put (Δ≈0), shell
 * layout-shift is absent, the disconnect notice is visible without covering
 * the board/controls, and the table never scrolls.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

const SEED = 7;

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone-390", width: 390, height: 844 },
  { name: "phone-360", width: 360, height: 740 },
  { name: "landscape", width: 844, height: 390 },
] as const;

type Box = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

const PLAYER_SHELL: ReadonlyArray<readonly [string, string]> = [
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

const SPECTATOR_SHELL: ReadonlyArray<readonly [string, string]> = [
  ["table", '[data-testid="online-watch"]'],
  ["field", '[data-area="field"]'],
  ["board", '[data-testid="table"]'],
  ["hand", '[data-area="hand"]'],
  ["opponent", '[data-area="opponent"]'],
  ["panel", '[data-area="panel"]'],
  ["header", '[data-testid="spectator-header"]'],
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
      // bbox assertions still cover stability
    }
  });
}

async function resetShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as Window & { __rbShifts?: unknown[] }).__rbShifts = [];
  });
}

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

async function shellBoxes(
  page: Page,
  entries: ReadonlyArray<readonly [string, string]> = PLAYER_SHELL,
): Promise<Record<string, Box | null>> {
  return page.evaluate(
    (selectors) => {
      const result: Record<string, { x: number; y: number; w: number; h: number } | null> = {};
      for (const [name, selector] of selectors) {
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
    entries as unknown as Array<[string, string]>,
  );
}

function expectBoxesStable(
  before: Record<string, Box | null>,
  after: Record<string, Box | null>,
  selectors: ReadonlyArray<readonly [string, string]>,
  label: string,
): void {
  for (const [name] of selectors) {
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

function overlaps(a: Box, b: Box): boolean {
  return (
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1.5 &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1.5
  );
}

function insideViewport(box: Box, label: string, width: number, height: number): void {
  expect(box.x, `${label}: left`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label}: top`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.w, `${label}: right`).toBeLessThanOrEqual(width + 1);
  expect(box.y + box.h, `${label}: bottom`).toBeLessThanOrEqual(height + 1);
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, "bounding box").not.toBeNull();
  return { x: box!.x, y: box!.y, w: box!.width, h: box!.height };
}

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const settled = (page: Page) =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="battlefield-pick"]') === null &&
          document.querySelector('[data-testid="turn-order-pick"]') === null &&
          document.querySelector('[data-testid="mulligan"]') === null &&
          document.querySelector('[data-testid="ready-to-start"]') === null,
      );
    if ((await settled(pageA)) && (await settled(pageB))) return;
    for (const page of [pageA, pageB]) {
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
        const goFirst = toss.getByRole("button", { name: "Go first" });
        if (await visible(goFirst)) await goFirst.click({ timeout: 1_000 }).catch(() => {});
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
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

async function onlineAction(pageA: Page, pageB: Page): Promise<string> {
  const before = await pageA.locator('[data-testid="match-table"]').getAttribute("data-seq");
  const seqA = () => pageA.locator('[data-testid="match-table"]').getAttribute("data-seq");
  const changed = async (): Promise<boolean> => {
    for (let wait = 0; wait < 20; wait += 1) {
      if ((await seqA()) !== before) return true;
      await pageA.waitForTimeout(100);
    }
    return false;
  };
  const cancelIfTargeting = async (page: Page): Promise<boolean> => {
    const cancel = page
      .getByRole("button", { name: "Cancel", exact: true })
      .filter({ visible: true })
      .first();
    if (!(await visible(cancel))) return false;
    await cancel.click({ timeout: 1_000 }).catch(() => {});
    await page.waitForTimeout(100);
    return true;
  };
  const pages = [pageA, pageB];
  let triedCard = false;
  for (let attempt = 0; attempt < 18; attempt += 1) {
    let cancelled = false;
    for (const page of pages) cancelled = (await cancelIfTargeting(page)) || cancelled;
    if (cancelled) continue;
    if (!triedCard) {
      for (const page of pages) {
        const handCard = page
          .locator(
            '[data-area="hand"] button[aria-label$=", playable"]:not([disabled]), ' +
              '[data-area="hand"] [role="button"][aria-label$=", playable"]:not([aria-disabled="true"])',
          )
          .filter({ visible: true })
          .first();
        if (!(await visible(handCard))) continue;
        triedCard = true;
        await handCard.click({ timeout: 1_000 }).catch(() => {});
        await page.waitForTimeout(180);
        for (let step = 0; step < 4; step += 1) {
          const confirm = page
            .getByRole("button", { name: "Confirm play" })
            .filter({ visible: true })
            .first();
          if ((await visible(confirm)) && (await confirm.isEnabled().catch(() => false))) {
            await confirm.click({ timeout: 1_000 }).catch(() => {});
            await page.waitForTimeout(150);
            continue;
          }
          const autoPay = page
            .getByRole("button", { name: /^Auto pay for / })
            .filter({ visible: true })
            .first();
          if ((await visible(autoPay)) && (await autoPay.isEnabled().catch(() => false))) {
            await autoPay.click({ timeout: 1_000 }).catch(() => {});
            await page.waitForTimeout(150);
            continue;
          }
          const here = page
            .getByRole("button", { name: /^Play here:/ })
            .filter({ visible: true })
            .first();
          if ((await visible(here)) && (await here.isEnabled().catch(() => false))) {
            await here.click({ timeout: 1_000 }).catch(() => {});
            await page.waitForTimeout(180);
            continue;
          }
          break;
        }
        if (await changed()) return "play-card";
        await cancelIfTargeting(page);
        await page.keyboard.press("Escape").catch(() => {});
      }
    }
    for (const page of pages) {
      const candidate = page
        .getByRole("button", {
          name: /^(End Turn|Pass Focus|Confirm|Pass|Resolve)/,
        })
        .filter({ visible: true })
        .first();
      if (await candidate.isEnabled().catch(() => false)) {
        const name = (await candidate.textContent().catch(() => ""))?.trim() ?? "action";
        await candidate.click({ timeout: 1_000 }).catch(() => {});
        if (await changed()) return name.toLowerCase();
      }
    }
    await pageA.waitForTimeout(250);
  }
  throw new Error("no legal online action became available");
}

test("online table stays stable across actions and opponent disconnect/reconnect (#1029)", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const contexts: BrowserContext[] = [];
  try {
    const contextA = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    const contextB = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    const contextC = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    contexts.push(contextA, contextB, contextC);
    for (const context of [contextA, contextB, contextC]) {
      await context.addInitScript((url) => {
        (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
          url;
      }, fixture.wsUrl);
    }
    const pageA = await contextA.newPage();
    let pageB = await contextB.newPage();
    const pageC = await contextC.newPage();
    await installShiftRecorder(pageA);
    await installShiftRecorder(pageB);
    await installShiftRecorder(pageC);

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageA, "starter:annie");

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:garen");

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible({ timeout: 15_000 });
    await passInteractiveSetup(pageA, pageB);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await pageA.waitForTimeout(300);
    const actions: string[] = [];

    for (const viewport of VIEWPORTS) {
      const label = `${viewport.name} ${viewport.width}x${viewport.height}`;
      for (const page of [pageA, pageB, pageC]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
      }
      await pageA.waitForTimeout(300);
      await expectNoPageScroll(pageA, `${label} A`);
      await expectNoPageScroll(pageB, `${label} B`);
      await expectNoPageScroll(pageC, `${label} spectator`);

      // Real action: whoever has a legal control acts; both seats and the
      // spectator advance while the shell keeps its geometry.
      const playerBaseline = await shellBoxes(pageA);
      const spectatorBaseline = await shellBoxes(pageC, SPECTATOR_SHELL);
      const moves = actions.includes("play-card") ? 1 : 2;
      for (let move = 0; move < moves; move += 1) {
        await resetShifts(pageA);
        await resetShifts(pageC);
        const action = await onlineAction(pageA, pageB);
        actions.push(action);
        await pageA.waitForTimeout(500);
        const afterAction = await shellBoxes(pageA);
        const spectatorAfterAction = await shellBoxes(pageC, SPECTATOR_SHELL);
        expectBoxesStable(playerBaseline, afterAction, PLAYER_SHELL, `${label} after ${action} A`);
        expectBoxesStable(
          spectatorBaseline,
          spectatorAfterAction,
          SPECTATOR_SHELL,
          `${label} after ${action} spectator`,
        );
        const actionShift = await shellShift(pageA);
        expect(
          actionShift.total,
          `${label}: shell layout-shift after ${action}: ${actionShift.top.join(" | ")}`,
        ).toBeLessThan(0.005);
        const spectatorActionShift = await shellShift(pageC);
        expect(
          spectatorActionShift.total,
          `${label}: spectator layout-shift after ${action}: ${spectatorActionShift.top.join(" | ")}`,
        ).toBeLessThan(0.005);
        if (action === "play-card") break;
      }

      // Disconnect the opponent (p2): the notice shows without moving/cutting
      // the board, and the controls (Leave, timer/focus) stay reachable.
      const beforeDisconnectA = await shellBoxes(pageA);
      const beforeDisconnectC = await shellBoxes(pageC, SPECTATOR_SHELL);
      await resetShifts(pageA);
      await resetShifts(pageC);
      await pageB.close();
      const banner = pageA.getByTestId("presence-notice");
      await expect(banner).toBeVisible({ timeout: 10_000 });
      await expect(banner).toContainText(/disconnected/i);
      await expect(banner).toContainText(/waiting/i);
      const watchBanner = pageC.getByTestId("watch-presence-p2");
      await expect(watchBanner).toBeVisible({ timeout: 10_000 });
      await expect(watchBanner).toContainText(/disconnected/i);
      await pageA.waitForTimeout(250);

      const duringA = await shellBoxes(pageA);
      const duringC = await shellBoxes(pageC, SPECTATOR_SHELL);
      expectBoxesStable(beforeDisconnectA, duringA, PLAYER_SHELL, `${label} disconnect A`);
      expectBoxesStable(
        beforeDisconnectC,
        duringC,
        SPECTATOR_SHELL,
        `${label} disconnect spectator`,
      );
      const disconnectShift = await shellShift(pageA);
      expect(
        disconnectShift.total,
        `${label}: shell layout-shift on disconnect: ${disconnectShift.top.join(" | ")}`,
      ).toBeLessThan(0.005);
      const spectatorDisconnectShift = await shellShift(pageC);
      expect(
        spectatorDisconnectShift.total,
        `${label}: spectator layout-shift on disconnect: ${spectatorDisconnectShift.top.join(" | ")}`,
      ).toBeLessThan(0.005);
      await expectNoPageScroll(pageA, `${label} disconnect A`);
      await expectNoPageScroll(pageC, `${label} disconnect spectator`);

      const bannerBox = await boxOf(banner);
      insideViewport(bannerBox, `${label}: disconnect banner`, viewport.width, viewport.height);
      const watchBannerBox = await boxOf(watchBanner);
      insideViewport(
        watchBannerBox,
        `${label}: watch disconnect banner`,
        viewport.width,
        viewport.height,
      );
      const boardBox = (await boxOf(pageA.locator('[data-testid="table"]').first()))!;
      expect(overlaps(bannerBox, boardBox), `${label}: banner covers the board`).toBe(false);
      expect(overlaps(bannerBox, duringA.hand!), `${label}: banner covers the hand`).toBe(false);
      const visibleLeave = pageA.getByRole("button", { name: "Leave", exact: true });
      const leaveBox = await visibleLeave.evaluateAll((buttons) => {
        const shown = buttons
          .filter((button) => button.checkVisibility({ checkVisibilityCSS: true }))
          .map((button) => button.getBoundingClientRect())
          .filter((rect) => rect.width > 0 && rect.height > 0);
        if (shown.length === 0) return null;
        const rect = shown[0]!;
        return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
      });
      expect(leaveBox, `${label}: visible Leave`).not.toBeNull();
      insideViewport(leaveBox!, `${label}: Leave`, viewport.width, viewport.height);
      expect(overlaps(bannerBox, leaveBox!), `${label}: banner covers Leave`).toBe(false);
      const chipBox = await boxOf(pageA.getByTestId("spotlight-chip"));
      insideViewport(chipBox, `${label}: focus chip`, viewport.width, viewport.height);
      expect(overlaps(bannerBox, chipBox), `${label}: banner covers the focus chip`).toBe(false);
      const clock = pageA.getByTestId("player-clock").first();
      await expect(clock).toBeVisible();
      const clockBox = await boxOf(clock);
      insideViewport(clockBox, `${label}: timer`, viewport.width, viewport.height);

      // Reconnect the same seat by its stored token: the banner clears and the
      // shell returns to the exact same geometry.
      const pageB2 = await contextB.newPage();
      await installShiftRecorder(pageB2);
      await pageB2.goto(`/online/room/${code}`, { waitUntil: "domcontentloaded" });
      await expect(pageB2.getByTestId("match-table")).toBeVisible({ timeout: 15_000 });
      await expect(banner).toHaveCount(0, { timeout: 15_000 });
      await expect(watchBanner).toHaveCount(0, { timeout: 15_000 });
      await pageA.waitForTimeout(300);
      await expectNoPageScroll(pageA, `${label} reconnect A`);
      expectBoxesStable(
        beforeDisconnectA,
        await shellBoxes(pageA),
        PLAYER_SHELL,
        `${label} reconnect A`,
      );
      expectBoxesStable(
        beforeDisconnectC,
        await shellBoxes(pageC, SPECTATOR_SHELL),
        SPECTATOR_SHELL,
        `${label} reconnect spectator`,
      );
      const reconnectShift = await shellShift(pageA);
      expect(
        reconnectShift.total,
        `${label}: shell layout-shift on reconnect: ${reconnectShift.top.join(" | ")}`,
      ).toBeLessThan(0.005);
      const spectatorReconnectShift = await shellShift(pageC);
      expect(
        spectatorReconnectShift.total,
        `${label}: spectator layout-shift on reconnect: ${spectatorReconnectShift.top.join(" | ")}`,
      ).toBeLessThan(0.005);
      pageB = pageB2;
    }
    expect(actions, `online actions: ${actions.join(", ")}`).toContain("play-card");
  } finally {
    for (const context of contexts) await context.close().catch(() => undefined);
  }
});
