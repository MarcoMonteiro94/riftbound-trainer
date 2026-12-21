/**
 * E2E das estatísticas globais (S8, #1102): login real contra o mock Supabase,
 * fixtures semeadas num Postgres local de teste (nunca produção), filtros por
 * URL, amostra mínima, privacidade, empty/invalid, API cacheada e viewports
 * (1440, 390, 360, 844 paisagem) em dark/light.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { optionalLocalStatsDatabase } from "../support/stats-database";

const PLAYER_A = "11111111-1111-4111-8111-111111111111";
const PLAYER_B = "22222222-2222-4222-8222-222222222222";
const PLAYER_C = "33333333-3333-4333-8333-333333333333";
const RANKED_D = "44444444-4444-4444-8444-444444444444";
const RANKED_E = "55555555-5555-4555-8555-555555555555";
const DECK_D1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DECK_D2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DECK_D3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const SEASON = "2031-03";
const EMPTY_SEASON = "2031-04";
const MATCH_IDS = [
  "40000000-0000-4000-8000-000000000001",
  "40000000-0000-4000-8000-000000000002",
  "40000000-0000-4000-8000-000000000003",
  "40000000-0000-4000-8000-000000000004",
  "40000000-0000-4000-8000-000000000005",
];

// Sem DATABASE_URL o spec é pulado; uma URL de produção/Supabase aborta aqui.
const dbUrl = optionalLocalStatsDatabase();
test.skip(
  dbUrl === null,
  "Global stats E2E needs a local test Postgres in DATABASE_URL (never production).",
);

let sql: postgres.Sql | null = null;

type SeedMatch = {
  readonly id: string;
  readonly mode: "casual" | "ranked";
  readonly finishedAt: string;
  readonly winnerSeat: "p1" | "p2";
  readonly p1AccountId: string;
  readonly p2AccountId: string;
  readonly p1: {
    readonly source: "starter" | "saved" | "custom";
    readonly deckId: string | null;
    readonly name: string;
    readonly legend: string;
    readonly champion: string;
  };
  readonly p2: SeedMatch["p1"];
};

const STARTER: SeedMatch["p1"] = {
  source: "starter",
  deckId: null,
  name: "Annie Starter",
  legend: "Annie",
  champion: "Garen",
};
const BOB: SeedMatch["p1"] = {
  source: "saved",
  deckId: DECK_D1,
  name: "Bob Aggro",
  legend: "Annie",
  champion: "Jinx",
};
const RAMP: SeedMatch["p1"] = {
  source: "custom",
  deckId: null,
  name: "Ramp",
  legend: "Garen",
  champion: "Darius",
};
const SAVED_OLD: SeedMatch["p1"] = {
  source: "saved",
  deckId: DECK_D2,
  name: "Old Saved",
  legend: "Annie",
  champion: "Jinx",
};
const SAVED_RENAMED: SeedMatch["p1"] = { ...SAVED_OLD, name: "Renamed Deck" };
const RANKED_TEST: SeedMatch["p1"] = {
  source: "saved",
  deckId: DECK_D3,
  name: "Ranked Test Deck",
  legend: "Lux",
  champion: "Garen",
};

const MATCHES: readonly SeedMatch[] = [
  {
    id: MATCH_IDS[0]!,
    mode: "casual",
    finishedAt: "2031-03-05T12:00:00.000Z",
    winnerSeat: "p1",
    p1AccountId: PLAYER_A,
    p2AccountId: PLAYER_B,
    p1: STARTER,
    p2: BOB,
  },
  {
    id: MATCH_IDS[1]!,
    mode: "casual",
    finishedAt: "2031-03-08T12:00:00.000Z",
    winnerSeat: "p1",
    p1AccountId: PLAYER_C,
    p2AccountId: PLAYER_A,
    p1: RAMP,
    p2: STARTER,
  },
  {
    id: MATCH_IDS[2]!,
    mode: "ranked",
    finishedAt: "2031-03-10T12:00:00.000Z",
    winnerSeat: "p1",
    p1AccountId: PLAYER_B,
    p2AccountId: PLAYER_A,
    p1: SAVED_OLD,
    p2: RAMP,
  },
  {
    id: MATCH_IDS[3]!,
    mode: "ranked",
    finishedAt: "2031-03-12T12:00:00.000Z",
    winnerSeat: "p1",
    p1AccountId: PLAYER_A,
    p2AccountId: PLAYER_C,
    p1: SAVED_RENAMED,
    p2: STARTER,
  },
  {
    id: MATCH_IDS[4]!,
    mode: "ranked",
    finishedAt: "2031-03-14T12:00:00.000Z",
    winnerSeat: "p1",
    p1AccountId: PLAYER_C,
    p2AccountId: PLAYER_B,
    p1: RANKED_TEST,
    p2: STARTER,
  },
];

async function seedStats(): Promise<void> {
  if (!sql) return;
  for (const match of MATCHES) {
    const winnerAccountId = match.winnerSeat === "p1" ? match.p1AccountId : match.p2AccountId;
    await sql`
      insert into match_history (
        match_id, room_id, rematch_of, mode, season, started_at, finished_at, duration_ms,
        end_reason, winner_seat, p1_account_id, p2_account_id, winner_account_id,
        p1_deck_source, p1_deck_id, p1_deck_name, p1_legend, p1_champion,
        p2_deck_source, p2_deck_id, p2_deck_name, p2_legend, p2_champion
      ) values (
        ${match.id}, ${match.id.replace("40000000", "50000000")}, null, ${match.mode}, ${SEASON},
        ${match.finishedAt}, ${match.finishedAt}, 60000,
        'victory', ${match.winnerSeat}, ${match.p1AccountId}, ${match.p2AccountId},
        ${winnerAccountId},
        ${match.p1.source}, ${match.p1.deckId}, ${match.p1.name}, ${match.p1.legend},
        ${match.p1.champion},
        ${match.p2.source}, ${match.p2.deckId}, ${match.p2.name}, ${match.p2.legend},
        ${match.p2.champion}
      )
      on conflict (match_id) do nothing`;
  }
  await sql`
    insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses) values
      (${PLAYER_A}, ${SEASON}, 950, 950, 1, 0, 1),
      (${PLAYER_B}, ${SEASON}, 1250, 1250, 1, 1, 0),
      (${PLAYER_C}, ${SEASON}, 1600, 1600, 2, 2, 0),
      (${RANKED_D}, ${SEASON}, 2000, 2000, 1, 1, 0)
    on conflict (account_id, season) do update set
      rating = excluded.rating,
      peak_rating = excluded.peak_rating,
      games = excluded.games,
      wins = excluded.wins,
      losses = excluded.losses`;
}

test.beforeAll(async () => {
  if (dbUrl === null) return;
  sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  await seedStats();
});

test.afterAll(async () => {
  await sql?.end();
});

const statsUrl = `/stats?period=season&season=${SEASON}`;

async function openStats(page: Page, url = statsUrl): Promise<void> {
  // Signed-in /stats fetches the authenticated API on the client (#1133).
  const apiResponse = page.waitForResponse(
    (response) => response.url().includes("/api/stats/global") && response.status() === 200,
  );
  const response = await page.goto(url);
  expect(response?.status()).toBe(200);
  await apiResponse;
  await expect(page.getByTestId("stats")).toBeVisible();
  await expect(page.getByTestId("stats-loading")).toHaveCount(0);
  await expect(page.getByTestId("stats-error")).toHaveCount(0);
}

async function visibleRows(page: Page, testId: string) {
  const tableVisible = await page.getByTestId(`${testId}-table`).isVisible();
  return tableVisible
    ? page.locator(`[data-testid="${testId}-row"]:visible`)
    : page.locator(`[data-testid="${testId}-card"]:visible`);
}

test("guests are redirected from /stats and get 401 from the API", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto(`/stats?period=season&season=${SEASON}`);
    await expect(guestPage).toHaveURL(/\/login\?next=/);
    const next = new URL(guestPage.url()).searchParams.get("next");
    expect(next).toBe(`/stats?period=season&season=${SEASON}`);
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();

    const response = await guest.request.get("/api/stats/global");
    expect(response.status()).toBe(401);
    expect(await response.json()).toMatchObject({ error: "unauthorized" });
    expect(response.headers()["cache-control"]).toBe("no-store");
  } finally {
    await guest.close();
  }
});

test("signed-in /stats loads from the authenticated API with error, retry and loading states", async ({
  page,
}) => {
  test.setTimeout(120_000);
  let calls = 0;
  let openGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  await page.route("**/api/stats/global**", async (route) => {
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

  const response = await page.goto(statsUrl);
  expect(response?.status()).toBe(200);
  const error = page.getByTestId("stats-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("Couldn't load global stats");
  await expect(page.locator(".btn-primary")).toHaveCount(1);
  await expect(page.getByTestId("stats")).not.toContainText("internal_error");

  await page.getByTestId("stats-retry").click();
  const loading = page.getByTestId("stats-loading");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("status")).toContainText("Loading global stats");
  openGate();
  await expect(page.getByTestId("stats-card-matches")).toContainText("5");
  await expect(page.getByTestId("stats-error")).toHaveCount(0);
  expect(calls).toBeGreaterThanOrEqual(2);
});

test("signed-in global stats show aggregates, filters, empty/invalid states, privacy and API", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await openStats(page);

  await expect(page.getByRole("heading", { level: 1, name: "Global stats" })).toBeVisible();
  await expect(page.getByTestId("stats")).toContainText("March 2031 (UTC)");
  await expect(page.getByTestId("period-select")).toHaveValue("season");
  await expect(page.getByTestId("mode-select")).toHaveValue("all");
  await expect(page.getByTestId("season-select")).toHaveValue(SEASON);
  await expect(page.getByTestId("stats-card-matches")).toContainText("5");
  await expect(page.getByTestId("stats-card-players")).toContainText("3");
  await expect(page.getByTestId("stats-card-games")).toContainText("5–5");
  await expect(page.getByTestId("stats-totals-rate")).toContainText("Not enough games yet");
  await expect(page.getByTestId("stats-by-mode")).toContainText(
    "Casual 2 matches · 3 active players",
  );
  await expect(page.getByTestId("stats-by-mode")).toContainText(
    "Ranked 3 matches · 3 active players",
  );

  const legends = await visibleRows(page, "stats-legends");
  await expect(legends).toHaveCount(3);
  expect(
    await legends.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-name"))),
  ).toEqual(["Annie", "Garen", "Lux"]);
  await expect(legends.nth(0)).toContainText("7");
  await expect(legends.nth(0)).toContainText("3–4");
  await expect(legends.nth(0)).toContainText("Not enough games yet");
  await expect(legends.nth(0)).not.toContainText("Low sample");
  await expect(legends.nth(1)).toContainText("Low sample");
  await expect(legends.nth(2)).toContainText("Low sample");

  const champions = await visibleRows(page, "stats-champions");
  expect(
    await champions.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-name"))),
  ).toEqual(["Garen", "Jinx", "Darius"]);

  const decks = await visibleRows(page, "stats-decks");
  expect(
    await decks.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-name"))),
  ).toEqual(["Annie Starter", "Renamed Deck", "Ramp", "Ranked Test Deck", "Bob Aggro"]);
  await expect(decks.nth(1)).toContainText("Annie · Jinx");
  await expect(page.getByTestId("stats-decks")).not.toContainText("Old Saved");

  const distribution = page.getByTestId("stats-ranked-distribution");
  await expect(distribution).toContainText("March 2031 (UTC)");
  await expect(distribution).toContainText("4 ranked players");
  const buckets = distribution.locator('[data-testid="rating-bucket"]');
  await expect(buckets).toHaveCount(8);
  await expect(buckets.nth(0)).toContainText("Under 1000");
  await expect(buckets.nth(0)).toContainText("1 player");
  await expect(buckets.nth(3)).toContainText("1200–1299");
  await expect(buckets.nth(3)).toContainText("1 player");
  await expect(buckets.nth(7)).toContainText("1600+");
  await expect(buckets.nth(7)).toContainText("2 players");
  await expect(page.getByTestId("stats-leaderboard-link")).toHaveAttribute("href", "/leaderboard");

  const statsText = await page.getByTestId("stats").innerText();
  expect(statsText).not.toContain("@");
  expect(statsText).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  await expect(page.getByTestId("stats")).not.toContainText("accountId");
  await expect(page.getByTestId("stats")).not.toContainText("deckId");

  // Filters persist in the URL via the form; casual hides the ranked distribution.
  await page.getByTestId("mode-select").selectOption("casual");
  await page.getByTestId("stats-apply").click();
  await expect(page).toHaveURL(/\/stats\?period=season&mode=casual&season=2031-03$/);
  await expect(page.getByTestId("stats")).toBeVisible();
  await expect(page.getByTestId("stats-card-matches")).toContainText("2");
  await expect(page.getByTestId("stats-by-mode")).toContainText(
    "Casual 2 matches · 3 active players",
  );
  await expect(page.getByTestId("stats-ranked-distribution")).toHaveCount(0);
  const casualLegends = await visibleRows(page, "stats-legends");
  expect(
    await casualLegends.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-name"))),
  ).toEqual(["Annie", "Garen"]);

  await page.getByTestId("mode-select").selectOption("ranked");
  await page.getByTestId("stats-apply").click();
  await expect(page).toHaveURL(/\/stats\?period=season&mode=ranked&season=2031-03$/);
  await expect(page.getByTestId("stats-card-matches")).toContainText("3");
  await expect(page.getByTestId("stats-ranked-distribution")).toBeVisible();
  const rankedDecks = await visibleRows(page, "stats-decks");
  expect(
    await rankedDecks.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-name"))),
  ).toEqual(["Renamed Deck", "Annie Starter", "Ranked Test Deck", "Ramp"]);

  // Empty period and invalid filter states.
  await page.goto(`/stats?period=season&season=${EMPTY_SEASON}`);
  await expect(page.getByTestId("stats-empty")).toContainText("No matches yet");
  await expect(page.getByTestId("stats-empty-cta")).toHaveAttribute("href", "/play");
  await expect(page.getByTestId("stats-legends")).toHaveCount(0);
  await expect(page.getByTestId("stats-ranked-distribution")).toHaveCount(0);

  await page.goto("/stats?period=year");
  await expect(page.getByTestId("stats-invalid-filters")).toContainText("Period must be one of");
  await expect(page.getByTestId("stats-invalid-reset")).toHaveAttribute("href", "/stats");
  await page.getByTestId("stats-invalid-reset").click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByRole("heading", { level: 1, name: "Global stats" })).toBeVisible();
  await page.goto("/stats?mode=bogus");
  await expect(page.getByTestId("stats-invalid-filters")).toContainText("Mode must be one of");
  await page.goto("/stats?period=season&season=0000-01");
  await expect(page.getByTestId("stats-invalid-filters")).toContainText("YYYY-MM");
  await expect(page.getByTestId("stats-error")).toHaveCount(0);

  // Repeated query params use the first value, matching the API's URLSearchParams.get (#1168).
  await openStats(
    page,
    `/stats?period=season&period=all&mode=ranked&mode=all&season=${SEASON}&season=2031-12`,
  );
  await expect(page.getByTestId("period-select")).toHaveValue("season");
  await expect(page.getByTestId("mode-select")).toHaveValue("ranked");
  await expect(page.getByTestId("season-select")).toHaveValue(SEASON);
  await expect(page.getByTestId("stats-card-matches")).toContainText("3");
  await page.goto("/stats?period=year&period=season");
  await expect(page.getByTestId("stats-invalid-filters")).toContainText("Period must be one of");

  // API: private short cache, public projection, ignored unknown params and validation.
  const api = await page.request.get(
    `/api/stats/global?period=season&season=${SEASON}&mode=all&accountId=${PLAYER_B}`,
  );
  expect(api.status()).toBe(200);
  const cacheControl = api.headers()["cache-control"] ?? "";
  expect(cacheControl).toContain("private");
  expect(cacheControl).toContain("max-age=30");
  expect(cacheControl).not.toContain("public");
  expect(api.headers()["vary"] ?? "").toContain("Cookie");
  const payload = (await api.json()) as {
    period: string;
    season: string;
    mode: string;
    totals: { matches: number; activePlayers: number; winRate: number | null; notice: string };
    byMode: { casual: { matches: number }; ranked: { matches: number } };
    legends: { legend: string; games: number; winRate: number | null; notice: string | null }[];
    topDecks: { name: string; winRate: number | null }[];
    rankedDistribution: { season: string; totalPlayers: number } | null;
  };
  expect(payload.period).toBe("season");
  expect(payload.season).toBe(SEASON);
  expect(payload.mode).toBe("all");
  expect(payload.totals).toMatchObject({
    matches: 5,
    activePlayers: 3,
    winRate: null,
    notice: "Not enough games yet",
  });
  expect(payload.byMode).toMatchObject({ casual: { matches: 2 }, ranked: { matches: 3 } });
  expect(payload.legends.map((row) => row.legend)).toEqual(["Annie", "Garen", "Lux"]);
  expect(payload.legends.every((row) => row.winRate === null)).toBe(true);
  expect(payload.topDecks.map((row) => row.name)).toEqual([
    "Annie Starter",
    "Renamed Deck",
    "Ramp",
    "Ranked Test Deck",
    "Bob Aggro",
  ]);
  expect(payload.rankedDistribution).toMatchObject({ season: SEASON, totalPlayers: 4 });
  const raw = JSON.stringify(payload);
  for (const account of [PLAYER_A, PLAYER_B, PLAYER_C, RANKED_D, RANKED_E]) {
    expect(raw).not.toContain(account);
  }
  for (const deckId of [DECK_D1, DECK_D2, DECK_D3]) expect(raw).not.toContain(deckId);
  expect(raw).not.toContain("@");
  expect(raw).not.toContain("accountId");
  expect(raw).not.toContain("deckId");

  for (const query of [
    "period=year",
    "mode=bogus",
    `period=season&season=2031-13`,
    "period=season&season=0000-01",
  ]) {
    const bad = await page.request.get(`/api/stats/global?${query}`);
    expect(bad.status(), query).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "invalid_request" });
  }

  const anon = await browser.newContext();
  await anon.clearCookies();
  try {
    const baseURL = new URL(page.url()).origin;
    const unauthorized = await anon.request.get(`${baseURL}/api/stats/global`);
    expect(unauthorized.status()).toBe(401);
  } finally {
    await anon.close();
  }
});

test("stats fits 1440, 390, 360 and 844x390 in dark and light with 44px targets, focus and no shift", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as unknown as { __statsCls?: number }).__statsCls = 0;
    (window as unknown as { __statsResetCls?: () => void }).__statsResetCls = () => {
      (window as unknown as { __statsCls: number }).__statsCls = 0;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (shift.hadRecentInput !== true) {
          (window as unknown as { __statsCls: number }).__statsCls += shift.value ?? 0;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await openStats(page);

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
      await page.goto(statsUrl);
      await expect(page.getByTestId("stats")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByTestId("stats")).toContainText("March 2031 (UTC)");

      const layout = await page.evaluate(() => {
        const epsilon = 1;
        const viewportWidth = document.documentElement.clientWidth;
        const overflow = document.documentElement.scrollWidth - viewportWidth;
        const root = document.querySelector<HTMLElement>('[data-testid="stats"]')!;
        const visible = (element: HTMLElement) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden"
          );
        };
        const boxes = [
          root,
          ...root.querySelectorAll<HTMLElement>("header, form, section, table, ul, dl, li"),
        ]
          .filter(visible)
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
          ...root.querySelectorAll<HTMLElement>(
            "h1, h2, p, button, label, dt, dd, th, td, a, span",
          ),
        ]
          .filter((element) => {
            if (!visible(element)) return false;
            const style = getComputedStyle(element);
            if (style.clipPath !== "none" || style.position === "absolute") return false;
            return element.scrollWidth > element.clientWidth + epsilon;
          })
          .map((element) => `${element.tagName}:${element.textContent?.slice(0, 48)}`);
        const controls = [
          ...root.querySelectorAll<HTMLElement>(
            "select, button, [data-testid='stats-reset'], [data-testid='stats-leaderboard-link']",
          ),
        ]
          .filter(visible)
          .map((element) => ({
            id: element.dataset.testid ?? element.id ?? element.tagName,
            height: element.getBoundingClientRect().height,
          }))
          .filter((control) => control.height < 44);
        return { overflow, boxes, clippedText, smallControls: controls };
      });
      expect(layout.overflow, `${theme} ${viewport.name} horizontal overflow`).toBeLessThanOrEqual(
        0,
      );
      const outside = layout.boxes.filter((box) => box.right > viewport.width + 1 || box.left < -1);
      expect(outside, `${theme} ${viewport.name} boxes outside viewport`).toEqual([]);
      expect(layout.clippedText, `${theme} ${viewport.name} clipped text`).toEqual([]);
      expect(layout.smallControls, `${theme} ${viewport.name} small targets`).toEqual([]);

      const colors = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        const title = getComputedStyle(document.querySelector("h1")!);
        return { bg: body.backgroundColor, text: title.color };
      });
      expect(colors.bg.length).toBeGreaterThan(0);
      expect(colors.text.length).toBeGreaterThan(0);

      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.evaluate(() =>
        (window as unknown as { __statsResetCls?: () => void }).__statsResetCls?.(),
      );
      await page.waitForTimeout(150);
      const cls = await page.evaluate(
        () => (window as unknown as { __statsCls?: number }).__statsCls ?? 0,
      );
      expect(cls, `${theme} ${viewport.name} CLS`).toBeLessThan(0.01);

      await testInfo.attach(`stats-${theme}-${viewport.name}.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
  }

  // Keyboard: tab from the period select through mode/season to Apply, focus ring, submit.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(statsUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Global stats" })).toBeVisible();
  const period = page.getByTestId("period-select");
  await period.focus();
  await expect(period).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("mode-select")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("season-select")).toBeFocused();
  await page.keyboard.press("Tab");
  const apply = page.getByTestId("stats-apply");
  await expect(apply).toBeFocused();
  const outline = await apply.evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline.style).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/stats\?period=season&mode=all&season=2031-03$/);
  await expect(page.getByTestId("stats")).toBeVisible();
});
