/**
 * #1169: sessão expirada depois do SSR. O shell da página já renderizou com
 * sessão válida; quando o fetch client-side das APIs (`/api/me/*`,
 * `/api/leaderboard`, `/api/stats/meta`) recebe `401`, a tela manda para
 * `/login?next=<path+query atual>` (ou, em /stats #1290, mostra o estado
 * "Your session expired" com o mesmo link) em vez de mostrar erro transitório
 * com um "Try again" que nunca funciona. O cookie é apagado no request da API
 * para simular a expiração/revogação real e o login não devolver o usuário.
 */
import { expect, test, type Page, type Route } from "@playwright/test";

function unauthorizedBody(): string {
  return JSON.stringify({ error: "unauthorized", message: "Sign in to continue." });
}

async function fulfillUnauthorized(route: Route) {
  await route.fulfill({
    status: 401,
    contentType: "application/json",
    headers: { "Cache-Control": "no-store" },
    body: unauthorizedBody(),
  });
}

async function expectLoginRedirect(page: Page, next: string) {
  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(next);
  await expect(page.getByTestId("login-screen")).toBeVisible();
}

const CURRENT_SEASON = new Date().toISOString().slice(0, 7);

const STATS_PAYLOAD = {
  games: 2,
  wins: 1,
  losses: 1,
  winRate: 0.5,
  streak: null,
  byMode: {
    casual: { games: 1, wins: 1, losses: 0, winRate: 1 },
    ranked: { games: 1, wins: 0, losses: 1, winRate: 0 },
  },
  ranked: null,
  topDecks: [],
};

const MATCH = {
  matchId: "20000000-0000-4000-8000-000000000001",
  mode: "casual",
  result: "win",
  opponent: { displayName: "Rival One" },
  yourDeck: { name: "Annie Starter", legend: "Annie", champion: "Garen", source: "starter" },
  opponentDeck: { name: "Lux Starter", legend: "Lux", champion: "Garen" },
  durationMs: 60_000,
  startedAt: "2026-12-01T10:00:00.000Z",
  finishedAt: "2026-12-01T10:01:00.000Z",
  reason: "victory",
  ratingDelta: null,
  season: "2026-12",
};

test("expired session on /you redirects to login with path and query in next", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/me/**", async (route) => {
    apiCalls += 1;
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });
  await page.goto("/you?mode=ranked&period=30d").catch(() => undefined);
  await expectLoginRedirect(page, "/you?mode=ranked&period=30d");
  // Sem loop de retry: uma única chamada à API e nenhum botão de retry.
  expect(apiCalls).toBe(1);
  await expect(page.getByTestId("you-error")).toHaveCount(0);
});

test("expired session on /stats shows Sign in preserving the filters", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/stats/meta**", async (route) => {
    apiCalls += 1;
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });
  const path = "/stats?period=season&mode=ranked&season=2031-03";
  await page.goto(path);
  await expect(page.getByTestId("stats-session-expired")).toBeVisible();
  await expect(page.getByTestId("stats-session-expired")).toContainText("Your session expired");
  await expect(page.getByTestId("stats-error")).toHaveCount(0);
  expect(apiCalls).toBe(1);
  const signIn = page.getByTestId("stats-sign-in");
  await expect(signIn).toHaveAttribute("href", `/login?next=${encodeURIComponent(path)}`);
  await signIn.click();
  await expectLoginRedirect(page, path);
});

test("expired session on /leaderboard redirects to login preserving the season", async ({
  page,
}) => {
  let apiCalls = 0;
  await page.route("**/api/leaderboard**", async (route) => {
    apiCalls += 1;
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });
  const path = `/leaderboard?season=${CURRENT_SEASON}&limit=25`;
  await page.goto(path).catch(() => undefined);
  await expectLoginRedirect(page, path);
  expect(apiCalls).toBe(1);
  await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
});

test("expired session on a match detail redirects to login keeping the match path", async ({
  page,
}) => {
  const path = `/you/matches/${MATCH.matchId}`;
  await page.route("**/api/me/matches/**", async (route) => {
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });
  await page.goto(path).catch(() => undefined);
  await expectLoginRedirect(page, path);
  await expect(page.getByTestId("you-match-error")).toHaveCount(0);
});

test("401 on /you Load more redirects to login instead of keeping the retry error", async ({
  page,
}) => {
  const path = "/you?mode=ranked&period=30d";
  await page.route("**/api/me/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/me/stats") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(STATS_PAYLOAD),
      });
      return;
    }
    if (url.searchParams.get("cursor") === "cursor-page-2") {
      await page.context().clearCookies();
      await fulfillUnauthorized(route);
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ items: [MATCH], nextCursor: "cursor-page-2" }),
    });
  });

  await page.goto(path);
  await expect(page.getByTestId("you-load-more")).toBeVisible();
  await page.getByTestId("you-load-more").click();
  await expectLoginRedirect(page, path);
  await expect(page.getByTestId("you-more-error")).toHaveCount(0);
  await expect(page.getByTestId("you-error")).toHaveCount(0);
});

test("401 on /stats Try again shows Sign in instead of retrying forever", async ({ page }) => {
  const path = "/stats?period=season&mode=all&season=2031-03";
  let calls = 0;
  await page.route("**/api/stats/meta**", async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ error: "internal_error" }),
      });
      return;
    }
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });

  await page.goto(path);
  await expect(page.getByTestId("stats-error")).toBeVisible();
  await page.getByTestId("stats-retry").click();
  await expect(page.getByTestId("stats-session-expired")).toBeVisible();
  await expect(page.getByTestId("stats-error")).toHaveCount(0);
  await expect(page.getByTestId("stats-sign-in")).toHaveAttribute(
    "href",
    `/login?next=${encodeURIComponent(path)}`,
  );
});

test("401 on /leaderboard Try again redirects to login instead of retrying forever", async ({
  page,
}) => {
  const path = `/leaderboard?season=${CURRENT_SEASON}`;
  let calls = 0;
  await page.route("**/api/leaderboard**", async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ error: "internal_error" }),
      });
      return;
    }
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });

  await page.goto(path);
  await expect(page.getByTestId("leaderboard-error")).toBeVisible();
  await page.getByTestId("leaderboard-retry").click();
  await expectLoginRedirect(page, path);
  await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
});
