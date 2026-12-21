/**
 * E2E isolado de estatísticas (S5, #1049): usa o seed reutilizável em banco
 * Postgres local/CI (nunca Supabase produção; a guarda aborta se a URL não for
 * loopback), cria contas/deck/histórico/ranked numa temporada passada aleatória,
 * confere /leaderboard e a API pública sem PII, prova a limpeza ao final e
 * remove tudo de novo no afterAll. Sem estado injetado no jogo.
 */
import { expect, test, type Page } from "@playwright/test";
import { optionalLocalStatsDatabase } from "../support/stats-database";
import { randomPastStatsSeason } from "../support/stats-fixtures";
import { seedStatsData, type StatsSeed } from "../support/stats-seed";

// Sem DATABASE_URL o spec é pulado; uma URL de produção/Supabase aborta aqui.
const localDb = optionalLocalStatsDatabase();
test.skip(
  localDb === null,
  "Stats seed E2E needs a local test Postgres in DATABASE_URL (never production).",
);

let seed: StatsSeed | null = null;
let season = "";

test.beforeAll(async () => {
  if (localDb === null) return;
  season = randomPastStatsSeason();
  seed = await seedStatsData({ url: localDb, season });
});

test.afterAll(async () => {
  if (seed === null) return;
  await seed.cleanup();
  await seed.close();
});

function monthLabel(value: string): string {
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year!, month! - 1, 1)));
}

async function visibleRows(page: Page) {
  const tableVisible = await page.getByTestId("leaderboard-table").isVisible();
  return tableVisible
    ? page.locator('[data-testid="leaderboard-row"]:visible')
    : page.locator('[data-testid="leaderboard-card"]:visible');
}

test("stats seed feeds leaderboard and API without PII, then cleans everything up", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  if (seed === null) throw new Error("stats seed was not created");
  const current = seed;
  const { accounts } = current;

  await page.goto(`/leaderboard?season=${current.season}`);
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
  await expect(page.getByTestId("leaderboard")).toContainText(monthLabel(current.season));
  await expect(page.getByTestId("leaderboard")).toContainText("UTC");

  const rows = await visibleRows(page);
  await expect(rows).toHaveCount(3);
  expect(
    await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-rank"))),
  ).toEqual(["1", "2", "3"]);
  await expect(rows.nth(0)).toContainText("Stats Rival");
  await expect(rows.nth(0)).toContainText("1510");
  await expect(rows.nth(0)).toContainText("10–5");
  await expect(rows.nth(1)).toContainText("Stats Player");
  await expect(rows.nth(1)).toContainText("1420");
  await expect(rows.nth(1)).toContainText("7–5");
  await expect(rows.nth(2)).toContainText("Player");
  await expect(rows.nth(2)).toContainText("1180");
  await expect(rows.nth(2)).toContainText("Rookie");
  await expect(rows.nth(0)).toContainText("Silver");
  await expect(rows.nth(1)).toContainText("Bronze");
  // The signed-in E2E account has no ranked games in the isolated season.
  await expect(page.getByTestId("your-rank-line")).toHaveCount(0);
  await expect(page.getByTestId("your-rank")).toContainText(
    `You haven't played Ranked in ${monthLabel(current.season)}`,
  );

  const boardText = await page.getByTestId("leaderboard").innerText();
  expect(boardText).not.toContain("@test.local");
  expect(boardText).not.toContain(accounts.player.email);
  expect(boardText).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

  const api = await page.request.get(`/api/leaderboard?season=${current.season}`);
  expect(api.status()).toBe(200);
  const cacheControl = api.headers()["cache-control"] ?? "";
  expect(cacheControl).toContain("private");
  expect(cacheControl).not.toContain("public");
  const payload = (await api.json()) as {
    season: string;
    entries: { rank: number; displayName: string; rating: number; games: number }[];
    me: unknown;
  };
  expect(payload.season).toBe(current.season);
  expect(payload.me).toBeNull();
  expect(
    payload.entries.map((entry) => [entry.rank, entry.displayName, entry.rating, entry.games]),
  ).toEqual([
    [1, "Stats Rival", 1510, 15],
    [2, "Stats Player", 1420, 12],
    [3, "Player", 1180, 3],
  ]);
  const rawPayload = JSON.stringify(payload);
  for (const account of [accounts.player, accounts.rival, accounts.fallback]) {
    expect(rawPayload).not.toContain(account.id);
    expect(rawPayload).not.toContain(account.email);
  }
  expect(rawPayload).not.toContain("@test.local");

  const historyRows = await current.sql<{ match_id: string; mode: string; season: string }[]>`
    select match_id, mode, season from match_history
    where match_id in (${current.matchIds.casual}, ${current.matchIds.ranked})
    order by mode`;
  expect(historyRows).toEqual([
    { match_id: current.matchIds.casual, mode: "casual", season: current.season },
    { match_id: current.matchIds.ranked, mode: "ranked", season: current.season },
  ]);

  await testInfo.attach("stats-seeded-leaderboard", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  // Cleanup proof: after removing the seeded rows the isolated season is empty.
  await current.cleanup();
  await page.goto(`/leaderboard?season=${current.season}`);
  await expect(page.getByTestId("leaderboard-empty")).toBeVisible();
  await expect(page.getByTestId("leaderboard-table")).toHaveCount(0);
  const emptyApi = await page.request.get(`/api/leaderboard?season=${current.season}`);
  expect(emptyApi.status()).toBe(200);
  expect(((await emptyApi.json()) as { entries: unknown[] }).entries).toEqual([]);
  const remaining = await current.sql<{ count: number }[]>`
    select (
      (select count(*) from match_history
        where match_id in (${current.matchIds.casual}, ${current.matchIds.ranked}))
      + (select count(*) from ranked_matches where match_id = ${current.rankedMatchId})
      + (select count(*) from ranked_profiles
        where season = ${current.season}
          and account_id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id}))
      + (select count(*) from decks where id = ${current.savedDeckId})
      + (select count(*) from profiles
        where id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id}))
      + (select count(*) from auth.users
        where id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id}))
    )::int as count`;
  expect(remaining).toEqual([{ count: 0 }]);
});
