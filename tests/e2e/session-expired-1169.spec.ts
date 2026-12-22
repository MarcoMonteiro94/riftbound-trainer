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
import { mockYou } from "./support/you-fixtures";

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

const MATCH_ID = "20000000-0000-4000-8000-000000000001";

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
  const path = `/you/matches/${MATCH_ID}`;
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
  await mockYou(page);
  await page.route("**/api/me/matches**", async (route) => {
    if (!new URL(route.request().url()).searchParams.has("cursor")) return route.fallback();
    await page.context().clearCookies();
    await fulfillUnauthorized(route);
  });

  await page.goto(path);
  await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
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
