/**
 * E2E do assento substituído (#1132): abrir a mesma sala noutra aba do mesmo
 * contexto durante a partida fecha o socket da aba antiga com 4001 `replaced`.
 * A aba antiga deve mostrar o motivo explícito e o banner Offline, com
 * Concede/Menu não clicáveis, enquanto a aba nova continua jogando.
 */

import {
  expect,
  test,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;
const REPLACED = "This seat was opened in another tab.";

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: page === pageA ? "Go first" : "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

const VIEWPORTS: ReadonlyArray<{ readonly name: string; readonly options: BrowserContextOptions }> =
  [
    { name: "desktop", options: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ];

for (const { name, options } of VIEWPORTS) {
  test(`replaced seat tab shows the opened-in-another-tab error and dead controls in the table (${name})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const contextA: BrowserContext = await newAuthedContext(browser, options);
    const contextB: BrowserContext = await newAuthedContext(browser, options);
    let thirdTab: Page | null = null;
    try {
      for (const context of [contextA, contextB]) {
        await context.addInitScript((wsUrl: string) => {
          (
            window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }
          ).__RIFTBOUND_ONLINE_WS_URL__ = wsUrl;
        }, fixture.wsUrl);
      }
      const firstTab = await contextA.newPage();
      const pageB = await contextB.newPage();

      // A creates a room with a fixed seed; a second tab in the same context takes p1 in the lobby.
      await firstTab.goto(`/online?seed=${SEED}`);
      await openPrivateRoom(firstTab);
      await firstTab.getByTestId("online-create-name").fill("Ana");
      await firstTab.getByTestId("online-create").click();
      await expect(firstTab).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      const code = (await firstTab.getByTestId("online-room-code").textContent())!.trim();
      await expect(firstTab.getByTestId("online-lobby")).toBeVisible();

      const activeTab = await contextA.newPage();
      await activeTab.goto(`/online/room/${code}`);
      await expect(activeTab.getByTestId("online-lobby")).toBeVisible();
      await expect(firstTab.getByTestId("online-lobby-error")).toHaveText(REPLACED);
      await expect(firstTab.getByTestId("online-connection-banner")).toContainText("Offline");
      await expect(firstTab.getByTestId("online-connection-banner")).toHaveAttribute(
        "data-connection",
        "closed",
      );

      // B joins by code; both press Ready and reach the match table.
      await pageB.goto(`/online/room/${code}`);
      await expect(pageB.getByTestId("online-lobby")).toBeVisible();
      await activeTab.getByTestId("online-ready").click();
      await pageB.getByTestId("online-ready").click();
      await expect(activeTab.getByTestId("match-table")).toBeVisible();
      await expect(pageB.getByTestId("match-table")).toBeVisible();

      // A third tab takes the p1 seat during the match; the old active tab is replaced.
      thirdTab = await contextA.newPage();
      await thirdTab.goto(`/online/room/${code}`);
      await expect(thirdTab.getByTestId("match-table")).toBeVisible();
      await expect(thirdTab.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "0");

      // Lobby parity: explicit reason + Offline banner, not just a generic Offline.
      const replacedError = activeTab.getByTestId("online-room-error");
      await expect(replacedError).toBeVisible();
      await expect(replacedError).toHaveText(REPLACED);
      await expect(replacedError).toHaveAttribute("role", "alert");
      const replacedBanner = activeTab.getByTestId("online-connection-banner");
      await expect(replacedBanner).toBeVisible();
      await expect(replacedBanner).toContainText("Offline");
      await expect(replacedBanner).toHaveAttribute("data-connection", "closed");
      await expect(activeTab.locator("body")).toContainText(REPLACED);

      // Dead session: match controls are not clickable as if the seat were active.
      const replacedMenu = activeTab.getByTestId("match-menu-toggle");
      await expect(replacedMenu).toBeDisabled();
      const replacedConcede = activeTab.locator(
        '[data-testid="match-header"] button[aria-label="Concede"]',
      );
      await expect(replacedConcede).toBeDisabled();
      await expect(activeTab.getByTestId("board-leave")).toBeEnabled();

      await testInfo.attach(`replaced-tab-old-${name}`, {
        body: await activeTab.screenshot(),
        contentType: "image/png",
      });

      // The new tab works: controls are active and it drives the match through setup.
      await expect(thirdTab.getByTestId("match-menu-toggle")).toBeEnabled();
      await expect(
        thirdTab.locator('[data-testid="match-header"] button[aria-label="Concede"]'),
      ).toBeEnabled();
      await passInteractiveSetup(thirdTab, pageB);
      await expect(thirdTab.getByTestId("match-header")).toContainText("Turn 1");
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", /^[1-9]\d*$/);
      await testInfo.attach(`replaced-tab-new-${name}`, {
        body: await thirdTab.screenshot(),
        contentType: "image/png",
      });
    } finally {
      await thirdTab?.close().catch(() => undefined);
      await contextA.close().catch(() => undefined);
      await contextB.close().catch(() => undefined);
    }
  });
}
