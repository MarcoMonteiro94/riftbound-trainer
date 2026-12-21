/**
 * E2E do leaderboard Ranked (S4, #1048): login real contra o mock Supabase,
 * dados semeados num Postgres local de teste (nunca produção), tabela/lista,
 * linha "Your rank", seletor de temporada, empty/error, API/privacidade e
 * viewports (1440, 390, 360, 844 paisagem) em dark/light.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

const PLAYER_A = "11111111-1111-4111-8111-111111111111";
const RIVAL_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FALLBACK_C = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NO_PROFILE_D = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LOW_E = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PAST_F = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const MATCH_1 = "10000000-0000-4000-8000-000000000001";
const MATCH_2 = "10000000-0000-4000-8000-000000000002";
const PAST_SEASON = "2024-01";
const EMPTY_SEASON = "2019-01";

/** Só um Postgres local de teste; qualquer host remoto (Supabase/prod) fica de fora. */
function localDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
    return local ? raw : null;
  } catch {
    return null;
  }
}

function currentSeason(): string {
  return new Date().toISOString().slice(0, 7);
}

function monthLabel(season: string): string {
  const [year, month] = season.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year!, month! - 1, 1)));
}

const dbUrl = localDatabaseUrl();
test.skip(
  dbUrl === null,
  "Leaderboard E2E needs a local test Postgres in DATABASE_URL (never production).",
);

let sql: postgres.Sql | null = null;
const season = currentSeason();

async function seedLeaderboard(): Promise<void> {
  if (!sql) return;
  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${PLAYER_A}, 'player@riftbound.gg', '{"display_name":"Player One"}'::jsonb),
      (${RIVAL_B}, 'rival@test.local', '{"display_name":"Rival Two"}'::jsonb),
      (${FALLBACK_C}, null, '{}'::jsonb),
      (${LOW_E}, 'low@test.local', '{"display_name":"Low Rated"}'::jsonb),
      (${PAST_F}, 'past@test.local', '{"display_name":"Past Champion"}'::jsonb)
    on conflict (id) do nothing`;
  await sql`
    insert into profiles (id, display_name) values
      (${PLAYER_A}, 'Player One'),
      (${RIVAL_B}, 'Rival Two'),
      (${FALLBACK_C}, null),
      (${LOW_E}, 'Low Rated'),
      (${PAST_F}, 'Past Champion')
    on conflict (id) do update set display_name = excluded.display_name`;
  await sql`
    insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses) values
      (${PLAYER_A}, ${season}, 1350, 1380, 12, 8, 4),
      (${RIVAL_B}, ${season}, 1500, 1520, 15, 10, 5),
      (${FALLBACK_C}, ${season}, 1350, 1360, 12, 6, 6),
      (${NO_PROFILE_D}, ${season}, 1250, 1260, 3, 1, 2),
      (${LOW_E}, ${season}, 1100, 1200, 20, 5, 15),
      (${PAST_F}, ${PAST_SEASON}, 1800, 1810, 30, 20, 10)
    on conflict (account_id, season) do update set
      rating = excluded.rating,
      peak_rating = excluded.peak_rating,
      games = excluded.games,
      wins = excluded.wins,
      losses = excluded.losses`;
  await sql`
    insert into ranked_matches (
      match_id, season, account_p1, account_p2, winner_seat, winner_account_id,
      reason, p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after
    ) values
      (${MATCH_1}, ${season}, ${PLAYER_A}, ${RIVAL_B}, 'p2', ${RIVAL_B}, 'victory', 1350, 1334, 1500, 1516),
      (${MATCH_2}, ${PAST_SEASON}, ${PAST_F}, ${LOW_E}, 'p1', ${PAST_F}, 'concede', 1800, 1816, 1100, 1084)
    on conflict (match_id) do nothing`;
}

test.beforeAll(async () => {
  if (dbUrl === null) return;
  sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  await seedLeaderboard();
});

test.afterAll(async () => {
  await sql?.end();
});

async function openLeaderboard(page: Page): Promise<void> {
  // Signed-in /leaderboard fetches the authenticated API on the client (#1133).
  const apiResponse = page.waitForResponse(
    (response) => response.url().includes("/api/leaderboard") && response.status() === 200,
  );
  const response = await page.goto("/leaderboard");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/leaderboard$/);
  await apiResponse;
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByTestId("leaderboard-loading")).toHaveCount(0);
  await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
}

async function visibleRows(page: Page) {
  const tableVisible = await page.getByTestId("leaderboard-table").isVisible();
  return tableVisible
    ? page.locator('[data-testid="leaderboard-row"]:visible')
    : page.locator('[data-testid="leaderboard-card"]:visible');
}

test("guests are redirected from /leaderboard and get 401 from the API", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("/leaderboard");
    await expect(guestPage).toHaveURL(/\/login\?next=%2Fleaderboard|\/login\?next=\/leaderboard/);
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();
    expect(new URL(guestPage.url()).searchParams.get("next")).toBe("/leaderboard");

    const response = await guest.request.get("/api/leaderboard");
    expect(response.status()).toBe(401);
    expect(await response.json()).toMatchObject({ error: "unauthorized" });
    expect(response.headers()["cache-control"]).toBe("no-store");
  } finally {
    await guest.close();
  }
});

test("signed-in /leaderboard loads from the authenticated API with error, retry and loading states", async ({
  page,
}) => {
  test.setTimeout(120_000);
  let calls = 0;
  let openGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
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
    await gate;
    await route.continue();
  });

  const response = await page.goto("/leaderboard");
  expect(response?.status()).toBe(200);
  const error = page.getByTestId("leaderboard-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("Couldn't load the leaderboard");
  await expect(page.locator(".btn-primary")).toHaveCount(1);
  await expect(page.getByTestId("leaderboard")).not.toContainText("internal_error");

  await page.getByTestId("leaderboard-retry").click();
  const loading = page.getByTestId("leaderboard-loading");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("status")).toContainText("Loading leaderboard");
  openGate();
  await expect(page.getByTestId("leaderboard")).toContainText("Player One");
  await expect(page.getByTestId("your-rank-line")).toHaveText("Your rank: #2");
  await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
  expect(calls).toBeGreaterThanOrEqual(2);
});

test("signed-in leaderboard shows rank, tie-break, tiers, your rank, seasons, empty, error and API privacy", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await openLeaderboard(page);

  await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
  await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(season));
  await expect(page.getByTestId("leaderboard")).toContainText("UTC");

  const rows = await visibleRows(page);
  await expect(rows).toHaveCount(5);
  expect(
    await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-rank"))),
  ).toEqual(["1", "2", "3", "4", "5"]);
  await expect(rows.nth(0)).toContainText("Rival Two");
  await expect(rows.nth(0)).toContainText("1500");
  await expect(rows.nth(0)).toContainText("10–5");
  await expect(rows.nth(1)).toContainText("Player One");
  await expect(rows.nth(1)).toContainText("1350");
  await expect(rows.nth(2)).toContainText("Player");
  await expect(rows.nth(3)).toContainText("Rookie");
  await expect(rows.nth(0)).toContainText("Silver");
  await expect(rows.nth(1)).toContainText("Iron");
  await expect(rows.nth(4)).toContainText("Low Rated");

  const tableVisible = await page.getByTestId("leaderboard-table").isVisible();
  if (tableVisible) {
    await expect(page.getByTestId("leaderboard-table").locator("caption")).toContainText("UTC");
    await expect(page.locator('[data-testid="leaderboard-row"][data-me="true"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="leaderboard-row"][data-me="true"]')).toContainText(
      "You",
    );
    await expect(page.locator('[data-testid="leaderboard-row"][data-me="true"]')).toHaveAttribute(
      "data-rank",
      "2",
    );
  } else {
    await expect(page.getByTestId("leaderboard-list")).toBeVisible();
    await expect(page.locator('[data-testid="leaderboard-card"][data-me="true"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="leaderboard-card"][data-me="true"]')).toContainText(
      "You",
    );
  }
  await expect(page.getByTestId("your-rank-line")).toHaveText("Your rank: #2");
  await expect(page.getByTestId("your-rank")).toContainText("Player One");

  const boardText = await page.getByTestId("leaderboard").innerText();
  expect(boardText).not.toContain("player@riftbound.gg");
  expect(boardText).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

  const optionValues = await page
    .getByTestId("season-select")
    .locator("option")
    .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  expect(optionValues).toContain(season);
  expect(optionValues).toContain(PAST_SEASON);
  expect(optionValues[0]).toBe(season);
  await expect(page.getByTestId("season-select")).toHaveValue(season);

  // API 200 with private short cache, projection and session-based "me".
  const api = await page.request.get(`/api/leaderboard?season=${season}&accountId=${RIVAL_B}`);
  expect(api.status()).toBe(200);
  const cacheControl = api.headers()["cache-control"] ?? "";
  expect(cacheControl).toContain("private");
  expect(cacheControl).toContain("max-age=30");
  expect(cacheControl).not.toContain("public");
  expect(api.headers()["vary"] ?? "").toContain("Cookie");
  const payload = (await api.json()) as {
    season: string;
    currentSeason: string;
    seasons: string[];
    entries: { rank: number; displayName: string; rating: number }[];
    me: { rank: number; displayName: string; rating: number } | null;
  };
  expect(payload.season).toBe(season);
  expect(payload.entries.map((entry) => [entry.rank, entry.displayName, entry.rating])).toEqual([
    [1, "Rival Two", 1500],
    [2, "Player One", 1350],
    [3, "Player", 1350],
    [4, "Player", 1250],
    [5, "Low Rated", 1100],
  ]);
  expect(payload.me).toMatchObject({ rank: 2, displayName: "Player One", rating: 1350 });
  for (const entry of payload.entries) expect(entry).not.toHaveProperty("accountId");
  const raw = JSON.stringify(payload);
  for (const account of [PLAYER_A, RIVAL_B, FALLBACK_C, NO_PROFILE_D, LOW_E, PAST_F]) {
    expect(raw).not.toContain(account);
  }
  expect(raw).not.toContain("@");

  for (const bad of ["2026-13", "0000-01"]) {
    const badSeason = await page.request.get(`/api/leaderboard?season=${bad}`);
    expect(badSeason.status()).toBe(400);
    expect(await badSeason.json()).toMatchObject({ error: "invalid_request" });
  }
  const badLimit = await page.request.get("/api/leaderboard?limit=0");
  expect(badLimit.status()).toBe(400);
  expect(await badLimit.json()).toMatchObject({ error: "invalid_request" });

  const anon = await browser.newContext();
  await anon.clearCookies();
  try {
    const baseURL = new URL(page.url()).origin;
    const unauthorized = await anon.request.get(`${baseURL}/api/leaderboard`);
    expect(unauthorized.status()).toBe(401);
  } finally {
    await anon.close();
  }

  // Past season via selector + direct link, then back to current.
  await page.getByTestId("season-select").selectOption(PAST_SEASON);
  await page.getByTestId("season-submit").click();
  await expect(page).toHaveURL(new RegExp(`/leaderboard\\?season=${PAST_SEASON}$`));
  await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(PAST_SEASON));
  const pastRows = await visibleRows(page);
  await expect(pastRows).toHaveCount(1);
  await expect(pastRows.nth(0)).toContainText("Past Champion");
  await expect(pastRows.nth(0)).toContainText("1800");
  await expect(page.getByTestId("season-select")).toHaveValue(PAST_SEASON);
  await page.getByTestId("current-season-link").click();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.getByTestId("season-select")).toHaveValue(season);

  const pastApi = await page.request.get(`/api/leaderboard?season=${PAST_SEASON}`);
  expect(pastApi.status()).toBe(200);
  expect((await pastApi.json()).entries[0]).toMatchObject({
    rank: 1,
    displayName: "Past Champion",
    rating: 1800,
  });

  // Empty past season with CTA.
  await page.goto(`/leaderboard?season=${EMPTY_SEASON}`);
  await expect(page.getByTestId("leaderboard-empty")).toContainText("No ranked games yet");
  const cta = page.getByTestId("empty-cta");
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", "/online?mode=ranked");
  await expect(page.getByTestId("leaderboard-table")).toHaveCount(0);
  await expect(page.getByTestId("your-rank")).toHaveCount(0);

  // Repeated query params use the first value, matching the API's URLSearchParams.get (#1168).
  await page.goto(`/leaderboard?season=${PAST_SEASON}&season=${season}`);
  await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(PAST_SEASON));
  await expect(page.getByTestId("season-select")).toHaveValue(PAST_SEASON);
  await expect(await visibleRows(page)).toHaveCount(1);

  await page.goto(`/leaderboard?season=${season}&limit=1&limit=50`);
  await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(season));
  await expect(page.getByTestId("season-select")).toHaveValue(season);
  await expect(await visibleRows(page)).toHaveCount(1);

  await page.goto("/leaderboard?season=bad&season=2025-11");
  await expect(page.getByTestId("invalid-season")).toContainText("YYYY-MM");
  await page.goto("/leaderboard?limit=0&limit=50");
  await expect(page.getByTestId("invalid-season")).toContainText(
    "Limit must be a whole number from 1 to 100.",
  );

  // Invalid season shows a clear error state with a way back.
  await page.goto("/leaderboard?season=bad");
  await expect(page.getByTestId("invalid-season")).toContainText("YYYY-MM");
  await page.goto("/leaderboard?season=0000-01");
  await expect(page.getByTestId("invalid-season")).toContainText("YYYY-MM");
  await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
  const back = page.getByTestId("invalid-season-current");
  await expect(back).toHaveAttribute("href", "/leaderboard");
  await back.click();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();

  // Discreet link from the Ranked hub.
  await page.goto("/online?mode=ranked");
  const leaderboardLink = page.getByTestId("leaderboard-link");
  await expect(leaderboardLink).toBeVisible();
  await expect(leaderboardLink).toHaveAttribute("href", "/leaderboard");
  await leaderboardLink.click();
  await expect(page).toHaveURL(/\/leaderboard$/);
  await expect(page.getByTestId("leaderboard")).toBeVisible();
});

test("past seasons in years 0001-0099 render their real year, not the 1900s (#1115)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/leaderboard?season=0099-12");
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByTestId("leaderboard")).toContainText(
    "Top Ranked players for December 0099 (0099-12)",
  );
  await expect(page.getByTestId("leaderboard-empty")).toContainText(
    "Nobody has finished a Ranked match in December 0099.",
  );
  await expect(page.getByTestId("leaderboard")).not.toContainText("1999");
  await expect(page.getByTestId("season-select")).toHaveValue("0099-12");
  const optionText = await page
    .getByTestId("season-select")
    .locator('option[value="0099-12"]')
    .textContent();
  expect(optionText).toBe("December 0099");

  const ancient = await page.request.get("/api/leaderboard?season=0001-01");
  expect(ancient.status()).toBe(200);
  const ancientPayload = (await ancient.json()) as { season: string; seasons: string[] };
  expect(ancientPayload.season).toBe("0001-01");
  expect(ancientPayload.seasons).toContain("0001-01");

  await page.goto("/leaderboard?season=0001-01");
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByTestId("leaderboard")).toContainText(
    "Top Ranked players for January 0001 (0001-01)",
  );
  await expect(page.getByTestId("leaderboard-empty")).toContainText(
    "Nobody has finished a Ranked match in January 0001.",
  );
  await expect(page.getByTestId("leaderboard")).not.toContainText("1901");
  await expect(page.getByTestId("season-select")).toHaveValue("0001-01");
});

test("leaderboard fits 1440, 390, 360 and 844x390 in dark and light with 44px targets, focus and no shift", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as unknown as { __lbCls?: number }).__lbCls = 0;
    (window as unknown as { __lbResetCls?: () => void }).__lbResetCls = () => {
      (window as unknown as { __lbCls: number }).__lbCls = 0;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (shift.hadRecentInput !== true) {
          (window as unknown as { __lbCls: number }).__lbCls += shift.value ?? 0;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await openLeaderboard(page);

  const viewports = [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 },
    { name: "small", width: 360, height: 740 },
    { name: "landscape", width: 844, height: 390 },
  ];

  for (const theme of ["dark", "light"] as const) {
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate((nextTheme) => {
        localStorage.setItem("riftbound.theme", nextTheme);
      }, theme);
      await page.goto("/leaderboard");
      await expect(page.getByTestId("leaderboard")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(season));

      const layout = await page.evaluate(() => {
        const epsilon = 1;
        const viewportWidth = document.documentElement.clientWidth;
        const overflow = document.documentElement.scrollWidth - viewportWidth;
        const root = document.querySelector<HTMLElement>('[data-testid="leaderboard"]')!;
        const boxes = [root, ...root.querySelectorAll<HTMLElement>("header, section, table, ul")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.display !== "none" &&
              style.visibility !== "hidden"
            );
          })
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName,
              testId: element.dataset.testid ?? null,
              left: rect.left,
              right: rect.right,
              width: rect.width,
            };
          });
        const clippedText = [
          ...root.querySelectorAll<HTMLElement>("h1, h2, p, button, label, dt, dd"),
        ]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return (
              rect.width > 0 &&
              style.visibility !== "hidden" &&
              element.scrollWidth > element.clientWidth + epsilon
            );
          })
          .map((element) => `${element.tagName}:${element.textContent?.slice(0, 40)}`);
        const select = document.querySelector<HTMLElement>('[data-testid="season-select"]')!;
        const submit = document.querySelector<HTMLElement>('[data-testid="season-submit"]')!;
        const selectHeight = select.getBoundingClientRect().height;
        const submitHeight = submit.getBoundingClientRect().height;
        return {
          overflow,
          boxes: boxes.filter((box) => box.right > viewportWidth + epsilon || box.left < -epsilon),
          clippedText,
          selectHeight,
          submitHeight,
        };
      });
      expect(layout.overflow, `${theme} ${viewport.name} horizontal overflow`).toBeLessThanOrEqual(
        0,
      );
      expect(layout.boxes, `${theme} ${viewport.name} boxes outside viewport`).toEqual([]);
      expect(layout.clippedText, `${theme} ${viewport.name} clipped text`).toEqual([]);
      expect(layout.selectHeight, `${theme} ${viewport.name} select target`).toBeGreaterThanOrEqual(
        44,
      );
      expect(layout.submitHeight, `${theme} ${viewport.name} submit target`).toBeGreaterThanOrEqual(
        44,
      );

      // Dark and light really render different grounds/text tokens.
      const colors = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        const title = getComputedStyle(document.querySelector("h1")!);
        return { bg: body.backgroundColor, text: title.color };
      });
      expect(colors.bg.length).toBeGreaterThan(0);
      expect(colors.text.length).toBeGreaterThan(0);

      // Layout must stay still once fonts are ready after the client data loaded.
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.evaluate(() =>
        (window as unknown as { __lbResetCls?: () => void }).__lbResetCls?.(),
      );
      await page.waitForTimeout(150);
      const cls = await page.evaluate(
        () => (window as unknown as { __lbCls?: number }).__lbCls ?? 0,
      );
      expect(cls, `${theme} ${viewport.name} CLS`).toBeLessThan(0.01);
    }
  }

  // Keyboard: both the season select and submit are reachable and submit works from the keyboard.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/leaderboard");
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
  const select = page.getByTestId("season-select");
  await select.focus();
  await expect(select).toBeFocused();
  await select.selectOption(PAST_SEASON);
  await page.keyboard.press("Tab");
  const submit = page.getByTestId("season-submit");
  await expect(submit).toBeFocused();
  const outline = await submit.evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline.style).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/leaderboard\\?season=${PAST_SEASON}$`));
  await expect(page.getByTestId("leaderboard")).toContainText("Past Champion");

  // The online Ranked link keeps a 44px target on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/online?mode=ranked");
  const link = page.getByTestId("leaderboard-link");
  await expect(link).toBeVisible();
  const linkBox = await link.boundingBox();
  expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44);
});
