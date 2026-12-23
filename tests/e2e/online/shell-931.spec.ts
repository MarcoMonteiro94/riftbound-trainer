/**
 * E2E #931: a sala online em jogo é full-bleed como a prática contra o bot —
 * sem shell do workspace (header/sidebar/abas/rodapé) e sem scroll de página
 * em desktop e mobile — enquanto o hub `/online` mantém o shell e o breadcrumb
 * "Online" (nunca "Workspace > Workspace").
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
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

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
    metrics.innerHeight,
  );
  expect(metrics.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
    metrics.innerWidth,
  );
}

for (const viewport of VIEWPORTS) {
  test(`${viewport.name} online room is full-bleed and /online keeps the shell (#931)`, async ({
    browser,
  }) => {
    const contextA: BrowserContext = await newAuthedContext(browser, {
      viewport: { width: viewport.width, height: viewport.height },
    });
    const contextB: BrowserContext = await newAuthedContext(browser, {
      viewport: { width: viewport.width, height: viewport.height },
    });
    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      // Hub: keeps the workspace shell and labels the breadcrumb "Online".
      await pageA.goto("/online");
      await expect(pageA.getByTestId("play-go")).toBeVisible();
      const header = pageA.getByTestId("site-header");
      await expect(header).toBeVisible();
      await expect(pageA.getByTestId("site-footer")).toBeVisible();
      expect(
        await header.getByText("Workspace", { exact: true }).count(),
        "breadcrumb shows Workspace twice",
      ).toBe(1);
      if (viewport.name === "mobile") {
        await expect(pageA.getByTestId("site-sidebar")).toBeHidden();
        await expect(pageA.getByTestId("mobile-tab-bar")).toBeVisible();
      } else {
        await expect(header.getByText("Online", { exact: true })).toBeVisible();
        await expect(pageA.getByTestId("site-sidebar")).toBeVisible();
        await expect(pageA.getByTestId("mobile-tab-bar")).toBeHidden();
      }

      // Create a room; the room route (lobby and match) owns the viewport.
      // Com seed, /online abre o hub de sala, e a partida fica reproduzível.
      await pageA.goto("/online?seed=7");
      await openPrivateRoom(pageA);
      await pageA.getByTestId("online-create-name").fill("Ana");
      await pageA.getByTestId("online-create").click();
      await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
      await expect(pageA.getByTestId("online-lobby")).toBeVisible();

      await pageB.goto(`/online/room/${code}`);
      await expect(pageB.getByTestId("online-lobby")).toBeVisible();
      await expect(pageB.getByTestId("online-seat-p1")).toContainText("Ana");
      await pageA.getByTestId("online-ready").click();
      await expect(pageA.getByTestId("online-lobby-status")).toContainText(
        /Waiting for .+ to get ready/,
      );
      await pageB.getByTestId("online-ready").click();

      // Both seats reach the live match table with no workspace shell.
      for (const [label, page] of [
        ["p1", pageA],
        ["p2", pageB],
      ] as const) {
        await expect(page.getByTestId("match-table")).toBeVisible();
        await expect(page.getByTestId("battlefield-pick")).toBeVisible();
        await expect(page.getByTestId("match-table").locator("h1")).toHaveText("Online");
        await expect(page.getByTestId("site-header")).toHaveCount(0);
        await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
        await expect(page.getByTestId("site-footer")).toHaveCount(0);
        await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
        await expectNoPageScroll(page, `${viewport.name} ${label}`);
        const box = await page.getByTestId("match-table").boundingBox();
        expect(box, `${viewport.name} ${label}: board box`).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
      }
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}
