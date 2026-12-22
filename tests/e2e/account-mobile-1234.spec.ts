/**
 * E2E #1234: conta não-beta no celular precisa de um caminho visível para
 * /account, /cosmetics e sign out. Prova em 390x844, 360x740 e 844x390 que o
 * link Account do topbar chega a /account (account-screen), que cosméticos e
 * sign out continuam alcançáveis e que a nav beta não volta nem há overflow.
 */
import { expect, test, type Page } from "@playwright/test";
import { NON_BETA_AUTH_STATE_PATH } from "./support/auth-state";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

const MOBILE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const overflowOf = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function expectTarget(locator: ReturnType<Page["getByTestId"]>, label: string) {
  await expect(locator, `${label} visible`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} box`).not.toBeNull();
  expect(box!.width, `${label} width`).toBeGreaterThanOrEqual(44);
  expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(44);
}

test.describe("non-beta mobile account path (#1234)", () => {
  test.use({ storageState: NON_BETA_AUTH_STATE_PATH });

  test("topbar Account reaches /account and sign out at 390x844, 360x740 and 844x390", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "mobile account flow");

    for (const viewport of MOBILE_VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto("/play");
      await expect(page.getByTestId("play-hub")).toBeVisible();

      const tabs = page.getByTestId("mobile-tab-bar");
      await expect(tabs).toBeVisible();
      await expect(tabs.getByRole("link")).toHaveText(["Home", "Cards", "Play", "Decks"]);
      await expect(tabs.getByRole("link", { name: "You", exact: true })).toHaveCount(0);
      await expect(page.getByTestId("site-sidebar")).toBeHidden();

      const account = page.getByTestId("shell-account-mobile");
      await expect(account).toHaveAccessibleName("Account");
      await expect(account).toHaveAttribute("href", "/account");
      await expectTarget(account, `Account link ${viewport.width}x${viewport.height}`);
      expect(await overflowOf(page), `/play ${viewport.width} overflow`).toBeLessThanOrEqual(0);

      await account.click();
      await expect(page).toHaveURL(/\/account$/);
      const screen = page.getByTestId("account-screen");
      await expect(screen).toBeVisible();
      await expect(screen).toContainText("new@riftbound.gg");
      await expectTarget(
        page.getByTestId("account-sign-out"),
        `Sign out button ${viewport.width}x${viewport.height}`,
      );
      if (COSMETICS_ENABLED) {
        const cosmetics = page.getByTestId("account-cosmetics");
        await expect(cosmetics).toHaveAttribute("href", "/cosmetics");
        await expectTarget(cosmetics, `Cosmetics link ${viewport.width}x${viewport.height}`);
        expect(await overflowOf(page), `/account ${viewport.width} overflow`).toBeLessThanOrEqual(
          0,
        );
        await cosmetics.click();
        await expect(page).toHaveURL(/\/cosmetics$/);
        await expect(page.getByTestId("shell-account-mobile")).toBeVisible();
        expect(await overflowOf(page), `/cosmetics ${viewport.width} overflow`).toBeLessThanOrEqual(
          0,
        );
      } else {
        await expect(page.getByTestId("account-cosmetics")).toHaveCount(0);
        await expect(screen).not.toContainText(/cosmetic/i);
        expect(await overflowOf(page), `/account ${viewport.width} overflow`).toBeLessThanOrEqual(
          0,
        );
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/play");
    await expect(page.getByTestId("play-hub")).toBeVisible();
    await page.getByTestId("shell-account-mobile").click();
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await page.getByTestId("account-sign-out").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("login-screen")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("account-screen")).toHaveCount(0);
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  });

  test("desktop keeps the sidebar sign out and hides the mobile-only account link", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop sidebar");

    await page.goto("/play");
    await expect(page.getByTestId("play-hub")).toBeVisible();
    const sidebar = page.getByTestId("site-sidebar");
    await expectTarget(sidebar.getByTestId("shell-sign-out"), "desktop sign out");
    await expect(sidebar.getByTestId("shell-sign-out")).toHaveText("Sign out");
    for (const label of ["You", "Stats", "Leaderboard"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    }
    await expect(page.getByTestId("shell-account-mobile")).toBeHidden();
    expect(await overflowOf(page), "desktop overflow").toBeLessThanOrEqual(0);
  });
});
