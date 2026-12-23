/**
 * E2E #1209: durante a divulgação, Leaderboard, Stats/You-stats e Ranked
 * ficam restritos às contas já cadastradas (beta). Este spec prova, nos
 * projetos desktop (1440x900) e mobile (390x844) do build de produção, que:
 * - a conta nova (criada depois do corte, fora da allowlist) não vê os itens
 *   no shell nem links de record no hub, recebe a mensagem amigável nas rotas
 *   diretas e 403 `beta_required` nas APIs, mas mantém Home, Practice, Cards,
 *   Decks e Online Casual/privada;
 * - a conta antiga (beta) e a conta nova na allowlist continuam com tudo.
 */
import { expect, test, type Page } from "@playwright/test";
import { ALLOWLISTED_AUTH_STATE_PATH, NON_BETA_AUTH_STATE_PATH } from "./support/auth-state";

const isMobileViewport = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

const overflowOf = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function expectNoBetaNav(page: Page): Promise<void> {
  if (isMobileViewport(page)) {
    const tabs = page.getByTestId("mobile-tab-bar");
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole("link")).toHaveText(["Home", "Cards", "Play", "Decks"]);
    await expect(tabs.getByRole("link", { name: "You", exact: true })).toHaveCount(0);
  } else {
    const sidebar = page.getByTestId("site-sidebar");
    await expect(sidebar).toBeVisible();
    for (const label of ["You", "Stats", "Leaderboard"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    }
    for (const label of ["Home", "Play", "Cards", "Decks"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
  }
}

async function expectBetaNav(page: Page): Promise<void> {
  if (isMobileViewport(page)) {
    const tabs = page.getByTestId("mobile-tab-bar");
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole("link")).toHaveText(["Home", "Cards", "Play", "Decks", "You"]);
  } else {
    const sidebar = page.getByTestId("site-sidebar");
    await expect(sidebar).toBeVisible();
    for (const label of ["You", "Stats", "Leaderboard"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
  }
}

async function expectLockedPage(page: Page, path: string, title: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), `${path} status`).toBe(200);
  const locked = page.getByTestId("beta-locked");
  await expect(locked).toBeVisible();
  await expect(page.getByTestId("beta-locked-title")).toHaveText(title);
  await expect(locked).toContainText("Coming soon");
  for (const testId of [
    "stats-loading",
    "stats-screen",
    "leaderboard-loading",
    "leaderboard",
    "you-card-skeleton",
    "you",
    "you-match-detail",
  ]) {
    await expect(page.getByTestId(testId), `${path} leaks ${testId}`).toHaveCount(0);
  }
  const play = page.getByTestId("beta-locked-play");
  await expect(play).toHaveAttribute("href", "/play");
  const box = await play.boundingBox();
  expect(box, `${path} play CTA box`).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await overflowOf(page), `${path} horizontal overflow`).toBeLessThanOrEqual(0);
}

test.describe("non-beta account (#1209)", () => {
  test.use({ storageState: NON_BETA_AUTH_STATE_PATH });

  test("hides beta nav, blocks stats pages with a friendly screen and returns 403 from the APIs", async ({
    page,
  }, testInfo) => {
    await page.goto("/play");
    await expect(page.getByTestId("play-hub")).toBeVisible();
    await expectNoBetaNav(page);
    const links = page.getByTestId("play-record-links");
    await expect(links.getByTestId("play-history")).toBeVisible();
    await expect(page.getByTestId("play-leaderboard-link")).toHaveCount(0);
    await expect(page.getByTestId("play-hub")).not.toContainText("Ranked");
    await expect(page.getByTestId("play-hub")).not.toContainText("Leaderboard");
    await expect(page.getByRole("button", { name: "Find Casual match" })).toBeVisible();
    expect(await overflowOf(page), "/play horizontal overflow").toBeLessThanOrEqual(0);

    await expectLockedPage(page, "/stats", "Global stats are coming soon");
    await expectLockedPage(page, "/leaderboard", "Leaderboard is coming soon");
    await expectLockedPage(page, "/you", "Your stats are coming soon");
    await expectLockedPage(page, "/you/matches/abc", "Your stats are coming soon");
    await testInfo.attach(`beta-locked-${testInfo.project.name}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    for (const path of [
      "/api/leaderboard",
      "/api/leaderboard?season=2026-12",
      "/api/stats/global",
      "/api/me/stats",
      "/api/me/matches",
      "/api/me/matches/10000000-0000-4000-8000-000000000001",
    ]) {
      const response = await page.context().request.get(path);
      expect(response.status(), path).toBe(403);
      expect(response.headers()["cache-control"], path).toBe("no-store");
      expect(await response.json(), path).toEqual({
        error: "beta_required",
        message: "This feature is coming soon.",
      });
    }
  });

  test("keeps Home, Practice, Cards, Decks and Casual/private Online reachable", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("site-sidebar")).toBeAttached();

    await page.goto("/practice?seed=1&vs=bot");
    await expect(page.getByTestId("match-table")).toBeVisible();

    await page.goto("/cards");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("card-grid").or(page.getByTestId("no-results"))).toBeVisible();

    await page.goto("/decks");
    await expect(page.getByTestId("deck-list")).toBeVisible();

    for (const path of ["/online", "/online?mode=ranked"]) {
      await page.goto(path);
      await expect(page.getByTestId("online-hub")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Ranked/ })).toHaveCount(0);
      await expect(page.getByTestId("online-hub")).toHaveAttribute("data-mode", "casual");
      await expect(page.getByTestId("play-leaderboard-link")).toHaveCount(0);
      await expect(page.getByTestId("play-go")).toContainText("Find Casual match");
      await expect(page.getByTestId("online-hub")).not.toContainText("Ranked");
      expect(await overflowOf(page), `${path} horizontal overflow`).toBeLessThanOrEqual(0);
    }

    await page.goto("/online?view=room");
    await expect(page.getByTestId("play-go")).toHaveText("Create a room");
    // On the phone the code field opens in a window behind "I have a code".
    const phoneEntry = page.getByRole("button", { name: "I have a code" });
    if (await phoneEntry.isVisible()) await phoneEntry.click();
    await expect(page.getByTestId("room-code-input").filter({ visible: true })).toBeVisible();
    const watch = page.getByTestId("room-watch").or(page.getByTestId("room-watch-sheet"));
    await expect(watch.filter({ visible: true })).toBeVisible();
    expect(await overflowOf(page), "room page horizontal overflow").toBeLessThanOrEqual(0);
  });
});

test.describe("beta accounts keep full access (#1209)", () => {
  test("existing account sees the beta nav, pages and APIs", async ({ page }) => {
    await page.goto("/play");
    await expect(page.getByTestId("play-hub")).toBeVisible();
    await expectBetaNav(page);
    await expect(page.getByTestId("play-leaderboard-link")).toBeVisible();
    await expect(page.getByTestId("play-hub")).toContainText("Ranked");

    for (const path of ["/stats", "/leaderboard", "/you"]) {
      await page.goto(path);
      await expect(page.getByTestId("beta-locked"), path).toHaveCount(0);
    }
    await page.goto("/stats");
    await expect(page.getByTestId("stats-page")).toBeVisible();
    await page.goto("/leaderboard");
    await expect(page.getByTestId("leaderboard-page")).toBeVisible();
    await page.goto("/you");
    await expect(page.getByTestId("you-page")).toBeVisible();
    await expect(page.getByTestId("you-profile")).toBeVisible();

    for (const path of [
      "/api/leaderboard",
      "/api/stats/global",
      "/api/me/stats",
      "/api/me/matches",
    ]) {
      const response = await page.context().request.get(path);
      expect(response.status(), path).not.toBe(401);
      expect(response.status(), path).not.toBe(403);
    }
  });
});

test.describe("allowlisted new account (#1209)", () => {
  test.use({ storageState: ALLOWLISTED_AUTH_STATE_PATH });

  test("keeps beta nav and stats pages even though it was created after the cutoff", async ({
    page,
  }) => {
    await page.goto("/play");
    await expectBetaNav(page);
    await expect(page.getByTestId("play-leaderboard-link")).toBeVisible();
    await page.goto("/stats");
    await expect(page.getByTestId("stats-page")).toBeVisible();
    await expect(page.getByTestId("beta-locked")).toHaveCount(0);
    const response = await page.context().request.get("/api/stats/global");
    expect(response.status()).not.toBe(401);
    expect(response.status()).not.toBe(403);
  });
});
