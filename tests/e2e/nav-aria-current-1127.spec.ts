/**
 * Regressão de a11y #1127: o item ativo da navegação global expõe
 * aria-current="page" em todas as rotas, inclusive /cosmetics no sidebar
 * desktop, mantendo o mesmo estado visual e um único item atual.
 */
import { expect, test, type Page } from "@playwright/test";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

const EMPTY_STATS = {
  games: 0,
  wins: 0,
  losses: 0,
  winRate: null,
  streak: null,
  byMode: {
    casual: { games: 0, wins: 0, losses: 0, winRate: null },
    ranked: { games: 0, wins: 0, losses: 0, winRate: null },
  },
  ranked: null,
  topDecks: [],
};

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

const SIDEBAR_LABELS = [
  "Home",
  "Play",
  "Cards",
  "Decks",
  "You",
  "Stats",
  "Leaderboard",
  ...(COSMETICS_ENABLED ? ["Cosmetics"] : []),
] as const;

const ROUTES = [
  { path: "/", active: "Home" },
  { path: "/play", active: "Play" },
  { path: "/online", active: "Play" },
  { path: "/cards", active: "Cards" },
  { path: "/decks", active: "Decks" },
  { path: "/you", active: "You" },
  { path: "/stats", active: "Stats" },
  { path: "/leaderboard", active: "Leaderboard" },
  ...(COSMETICS_ENABLED ? [{ path: "/cosmetics", active: "Cosmetics" }] : []),
] as const;

async function mockYouApis(page: Page) {
  await page.route("**/api/me/stats", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(EMPTY_STATS),
    }),
  );
  await page.route("**/api/me/matches**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ items: [], nextCursor: null }),
    }),
  );
}

test("desktop sidebar exposes aria-current=page only on the active route, including /cosmetics", async ({
  page,
}) => {
  test.skip(isMobile(page), "desktop sidebar");
  await mockYouApis(page);
  let activeBackground: string | null = null;

  for (const route of ROUTES) {
    await page.goto(route.path);
    const sidebar = page.getByTestId("site-sidebar");
    await expect(sidebar).toBeVisible();
    for (const label of SIDEBAR_LABELS) {
      const link = sidebar.getByRole("link", { name: label, exact: true });
      await expect(link).toBeVisible();
      if (label === route.active) await expect(link).toHaveAttribute("aria-current", "page");
      else await expect(link).not.toHaveAttribute("aria-current");
    }
    await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);

    if (COSMETICS_ENABLED) {
      const cosmetics = sidebar.getByRole("link", { name: "Cosmetics", exact: true });
      const cosmeticsTestId = sidebar.getByTestId("shell-cosmetics");
      if (route.active === "Cosmetics") {
        await expect(cosmeticsTestId).toHaveAttribute("aria-current", "page");
        await expect(cosmetics).toHaveAttribute("aria-current", "page");
      } else {
        await expect(cosmeticsTestId).not.toHaveAttribute("aria-current");
        await expect(cosmetics).not.toHaveAttribute("aria-current");
      }
      const cosmeticsBox = (await cosmetics.boundingBox())!;
      expect(cosmeticsBox.height, `${route.path} Cosmetics target`).toBeGreaterThanOrEqual(44);
    } else {
      await expect(sidebar.getByTestId("shell-cosmetics")).toHaveCount(0);
      await expect(sidebar.getByRole("link", { name: "Cosmetics", exact: true })).toHaveCount(0);
      await expect(sidebar).not.toContainText(/cosmetic/i);
    }

    const activeLink = sidebar.getByRole("link", { name: route.active, exact: true });
    const background = await activeLink.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background, `${route.path} active background`).not.toBe("rgba(0, 0, 0, 0)");
    if (activeBackground === null) activeBackground = background;
    else expect(background, `${route.path} shares the active look`).toBe(activeBackground);
  }

  if (COSMETICS_ENABLED) {
    await page.goto("/play");
    const sidebar = page.getByTestId("site-sidebar");
    await expect(sidebar.getByTestId("shell-cosmetics")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  }
});

test("mobile tab bar exposes aria-current=page only on the active tab on every route", async ({
  page,
}) => {
  test.skip(!isMobile(page), "mobile tab bar");
  await mockYouApis(page);
  const tabForRoute: Record<string, string | null> = {
    "/": "Home",
    "/play": "Play",
    "/online": "Play",
    "/cards": "Cards",
    "/decks": "Decks",
    "/you": "You",
    "/stats": null,
    "/leaderboard": null,
    ...(COSMETICS_ENABLED ? { "/cosmetics": null } : {}),
  };
  for (const [path, active] of Object.entries(tabForRoute)) {
    await page.goto(path);
    const tabs = page.getByTestId("mobile-tab-bar");
    await expect(tabs).toBeVisible();
    for (const label of ["Home", "Cards", "Play", "Decks", "You"] as const) {
      const tab = tabs.getByRole("link", { name: label, exact: true });
      await expect(tab).toBeVisible();
      if (label === active) await expect(tab).toHaveAttribute("aria-current", "page");
      else await expect(tab).not.toHaveAttribute("aria-current");
    }
    await expect(tabs.locator('[aria-current="page"]')).toHaveCount(active ? 1 : 0);
  }
});
