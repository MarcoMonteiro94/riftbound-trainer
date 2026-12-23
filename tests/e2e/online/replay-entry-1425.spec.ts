/**
 * E2E online #1425: o resultado casual e o Ranked mostram "Watch replay"
 * levando a `/you/matches/<id>/replay`, e o card continua cabendo nas quatro
 * telas e nos dois temas, sem scroll nem texto cortado. As capturas de aceite
 * vão para `REPLAY_SHOTS_DIR` quando definido.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import { setOverlayTheme, OVERLAY_THEMES, OVERLAY_VIEWPORTS } from "../support/overlay-matrix";
import { expectResultFits, measureResult } from "../support/result-fit";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";
import { passSetup } from "./setup";

test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;
const SEED = 7;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function contextFor(browser: Browser): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function startCasual(pages: readonly [Page, Page], practice = false): Promise<void> {
  const [pageA, pageB] = pages;
  await pageA.goto(`/online?seed=${SEED}`);
  await createRoom(pageA, { name: "Ana", undo: practice });
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
}

async function startRanked(pages: readonly [Page, Page]): Promise<void> {
  const [pageA, pageB] = pages;
  await Promise.all([pageA.goto("/online?mode=ranked"), pageB.goto("/online?mode=ranked")]);
  await pageA.getByTestId("play-go").click();
  await expect(pageA.getByTestId("queue-status")).toBeVisible();
  await pageB.getByTestId("play-go").click();
  for (const page of pages) {
    await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(page.getByTestId("match-table")).toBeVisible();
  }
  await passSetup(
    [
      { page: pageA, toss: "first" },
      { page: pageB, toss: "first" },
    ],
    { steps: 80 },
  );
  await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
  await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
}

async function concede(page: Page): Promise<void> {
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
}

async function matrix(page: Page, prefix: string, extra?: () => Promise<void>): Promise<void> {
  const folder = process.env.REPLAY_SHOTS_DIR;
  for (const viewport of OVERLAY_VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(page, theme);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (extra !== undefined) await extra();
      const metrics = await measureResult(page);
      expectResultFits(metrics, `${prefix} ${viewport.name} ${theme}`);
      expect(metrics.actions.map((action) => action.text)).toContain("Watch replay");
      if (folder !== undefined) {
        await page.screenshot({
          path: `${folder}/${prefix}-${viewport.width}x${viewport.height}-${theme}.png`,
        });
      }
    }
  }
}

test("online casual result offers Watch replay and fits every screen", async ({ browser }) => {
  test.setTimeout(180_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startCasual([pageA, pageB]);
    await concede(pageA);
    const link = pageA.getByTestId("online-watch-replay");
    await expect(link).toHaveText("Watch replay");
    await expect(link).toHaveAttribute("href", /^\/you\/matches\/[0-9a-f-]{36}\/replay$/i);
    const history = pageA.getByTestId("online-view-history");
    if (await history.isVisible().catch(() => false)) {
      const href = await history.getAttribute("href");
      expect(await link.getAttribute("href")).toBe(`${href}/replay`);
    }
    await matrix(pageA, "online-casual");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("online ranked result offers Watch replay and fits every screen", async ({ browser }) => {
  test.setTimeout(240_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startRanked([pageA, pageB]);
    await concede(pageB);
    const result = pageA.getByTestId("game-result");
    await expect(result).toBeVisible();
    await expect(pageA.getByTestId("ranked-result")).toHaveAttribute("data-state", "ready", {
      timeout: 20_000,
    });
    const link = pageA.getByTestId("online-watch-replay");
    await expect(link).toHaveText("Watch replay");
    await expect(link).toHaveAttribute("href", /^\/you\/matches\/[0-9a-f-]{36}\/replay$/i);
    await matrix(pageA, "online-ranked");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("online result without history has no empty secondary cell", async ({ browser }) => {
  test.setTimeout(120_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startCasual([pageA, pageB], true);
    await concede(pageA);
    await expect(pageA.getByTestId("online-view-history")).toHaveCount(0);
    await expect(pageA.getByTestId("online-watch-replay")).toHaveCount(0);
    for (const viewport of OVERLAY_VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        await pageA.evaluate(() => document.fonts.ready.then(() => true));
        const metrics = await measureResult(pageA);
        expectResultFits(metrics, `online-no-history ${viewport.name} ${theme}`);
        expect(metrics.secondaryRows.map((row) => row.labels)).toEqual([["Leave room"]]);
      }
    }
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
