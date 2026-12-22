/**
 * E2E da navegação global S9 (#1107): sidebar desktop com You/Stats/Leaderboard,
 * 5 abas mobile preservadas com You → /you, links internos entre as páginas,
 * entry points no hub /play, nav ativa, teclado/foco, guest sem vazamento de
 * rotas protegidas e zero overflow em 390/360/paisagem/1440.
 */
import { expect, test, type Page } from "@playwright/test";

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

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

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
  const season = new Date().toISOString().slice(0, 7);
  await page.route("**/api/leaderboard**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({
        season,
        currentSeason: season,
        seasons: [season],
        entries: [],
        me: null,
        players: 0,
        ahead: null,
      }),
    }),
  );
  await page.route("**/api/stats/meta**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({
        period: "season",
        season,
        mode: "ranked",
        periodLabel: "This season",
        updatedAt: new Date().toISOString(),
        matches: 0,
        players: 0,
        legends: [],
        cells: [],
        mirrors: [],
      }),
    }),
  );
}

async function expectSidebarLinks(page: Page) {
  const sidebar = page.getByTestId("site-sidebar");
  for (const [label, href] of [
    ["You", "/you"],
    ["Stats", "/stats"],
    ["Leaderboard", "/leaderboard"],
  ] as const) {
    const link = sidebar.getByRole("link", { name: label, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", href);
    const box = (await link.boundingBox())!;
    expect(box.height, `${label} target`).toBeGreaterThanOrEqual(44);
  }
}

async function expectMobileTabs(page: Page) {
  const tabs = page.getByTestId("mobile-tab-bar");
  await expect(tabs).toBeVisible();
  const links = tabs.getByRole("link");
  await expect(links).toHaveCount(5);
  await expect(links).toHaveText(["Home", "Cards", "Play", "Decks", "You"]);
  const you = tabs.getByRole("link", { name: "You", exact: true });
  await expect(you).toHaveAttribute("href", "/you");
  const box = (await you.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
}

test("desktop sidebar and mobile You tab reach /you, /stats and /leaderboard with active nav", async ({
  page,
}) => {
  await mockYouApis(page);
  await page.goto("/play");
  const hubLinks = page.getByTestId("play-record-links");
  await expect(hubLinks.getByTestId("play-you-link")).toHaveAttribute("href", "/you");
  await expect(hubLinks.getByTestId("play-stats-link")).toHaveAttribute("href", "/stats");
  await expect(hubLinks.getByTestId("play-leaderboard-link")).toHaveAttribute(
    "href",
    "/leaderboard",
  );

  if (isMobile(page)) {
    await expectMobileTabs(page);
    const youTab = page
      .getByTestId("mobile-tab-bar")
      .getByRole("link", { name: "You", exact: true });
    await youTab.click();
  } else {
    await expectSidebarLinks(page);
    const playLink = page
      .getByTestId("site-sidebar")
      .getByRole("link", { name: "Play", exact: true });
    await expect(playLink).toHaveAttribute("aria-current", "page");
    await page.getByTestId("site-sidebar").getByRole("link", { name: "You", exact: true }).click();
  }
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you-page")).toBeVisible();
  const header = page.getByTestId("site-header");
  await expect(header.locator("b").last()).toHaveText("You");
  if (!isMobile(page)) {
    await expect(
      page.getByTestId("site-sidebar").getByRole("link", { name: "You", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  } else {
    await expect(
      page.getByTestId("mobile-tab-bar").getByRole("link", { name: "You", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  }
  const youStats = page.getByTestId("you-stats-link");
  await expect(youStats).toHaveAttribute("href", "/stats");
  await expect(page.getByTestId("you-leaderboard-link")).toHaveAttribute("href", "/leaderboard");
  await youStats.click();

  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByTestId("stats-page")).toBeVisible();
  await expect(header.locator("b").last()).toHaveText("Stats");
  if (!isMobile(page)) {
    await expect(
      page.getByTestId("site-sidebar").getByRole("link", { name: "Stats", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  }
  // A tela nova de /stats (#1290) não traz link para o leaderboard; a navegação
  // global continua disponível pela sidebar (desktop) e pela rota direta.
  await page.goto("/leaderboard");

  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.getByTestId("leaderboard-page")).toBeVisible();
  await expect(header.locator("b").last()).toHaveText("Leaderboard");
  if (!isMobile(page)) {
    await expect(
      page.getByTestId("site-sidebar").getByRole("link", { name: "Leaderboard", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByTestId("site-sidebar").getByRole("link", { name: "Stats", exact: true }),
    ).not.toHaveAttribute("aria-current");
  }
  const profile = page.getByTestId("leaderboard-you-link");
  await expect(profile).toHaveAttribute("href", "/you");
  await profile.click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you-page")).toBeVisible();
});

test("keyboard focus reaches the new nav links and activates them", async ({ page }) => {
  await mockYouApis(page);
  await page.goto("/play");
  if (isMobile(page)) {
    const tabs = page.getByTestId("mobile-tab-bar");
    const decks = tabs.getByRole("link", { name: "Decks", exact: true });
    await decks.focus();
    await page.keyboard.press("Tab");
    const you = tabs.getByRole("link", { name: "You", exact: true });
    await expect(you).toBeFocused();
    const outline = await you.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline.style).not.toBe("none");
    expect(parseFloat(outline.width)).toBeGreaterThan(0);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/you$/);
  } else {
    const sidebar = page.getByTestId("site-sidebar");
    await sidebar.getByRole("link", { name: "Home", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(sidebar.getByRole("link", { name: "Play", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const you = sidebar.getByRole("link", { name: "You", exact: true });
    await expect(you).toBeFocused();
    const outline = await you.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline.style).not.toBe("none");
    expect(parseFloat(outline.width)).toBeGreaterThan(0);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/you$/);
    await expect(sidebar.getByRole("link", { name: "You", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

test("guests get no link to protected stats routes", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const page = await guest.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
    await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
    for (const href of ["/you", "/stats", "/leaderboard"]) {
      await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
    }
    await page.goto("/you");
    await expect(page).toHaveURL(/\/login\?next=%2Fyou$/);
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
    for (const href of ["/you", "/stats", "/leaderboard"]) {
      await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
    }
  } finally {
    await guest.close();
  }
});

test("the new routes do not overflow horizontally on phone, landscape or desktop", async ({
  page,
}) => {
  await mockYouApis(page);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 744 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    for (const route of ["/play", "/you", "/stats", "/leaderboard"]) {
      await page.goto(route);
      await expect(
        page.locator("[data-testid$='-page'], [data-testid='play-hub']").first(),
      ).toBeVisible();
      expect(
        await overflow(page),
        `${route} ${viewport.width}x${viewport.height}`,
      ).toBeLessThanOrEqual(0);
    }
  }
});
