/**
 * Respostas simuladas de `GET /api/leaderboard` para os estados de tela da
 * #1300 que o banco de teste não monta sem esforço (143 jogadores, temporada
 * vazia, você fora do top 100...). Dados determinísticos.
 */
import type { Page, Route } from "@playwright/test";
import type { LeaderboardEntry, LeaderboardPayload } from "../../../src/lib/leaderboard";

export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

const now = new Date();
export const SEASON = monthOf(now);
export const PAST_SEASON = monthOf(
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)),
);

export const LONG_NAME = "The Undefeated Gentleman of Piltover";
export const ME = "Player One";

const LEGENDS = [
  "Irelia - Blade Dancer",
  "Kennen - Heart of the Tempest",
  "Sett - The Boss",
  "Annie - Dark Child",
  "Jinx - Loose Cannon",
  "Azir - Emperor of the Sands",
  "Viktor - Herald of the Arcane",
  "Garen - Might of Demacia",
];

interface Seed {
  readonly name: string;
  readonly rating: number;
  readonly wins: number;
  readonly losses: number;
  readonly legend?: string | null;
  readonly lastMatchAt?: string | null;
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

/** Ordena por pontos e dá a mesma posição a quem empata, como a API. */
export function board(seeds: readonly Seed[]): LeaderboardEntry[] {
  const sorted = [...seeds].sort((a, b) => b.rating - a.rating);
  return sorted.map((seed, index) => ({
    rank: sorted.findIndex((other) => other.rating === seed.rating) + 1,
    displayName: seed.name,
    rating: seed.rating,
    peakRating: seed.rating + (index % 4) * 12,
    games: seed.wins + seed.losses,
    wins: seed.wins,
    losses: seed.losses,
    legend: seed.legend === undefined ? LEGENDS[index % LEGENDS.length]! : seed.legend,
    lastMatchAt: seed.lastMatchAt === undefined ? hoursAgo(index * 5 + 1) : seed.lastMatchAt,
  }));
}

export function payload(
  entries: readonly LeaderboardEntry[],
  options: {
    readonly season?: string;
    readonly me?: string | null;
    readonly players?: number;
    readonly seasons?: readonly string[];
  } = {},
): LeaderboardPayload {
  const index = entries.findIndex((entry) => entry.displayName === (options.me ?? ME));
  const me = options.me === null || index < 0 ? null : entries[index]!;
  return {
    season: options.season ?? SEASON,
    currentSeason: SEASON,
    seasons: options.seasons ?? [SEASON, PAST_SEASON],
    entries,
    me,
    players: options.players ?? entries.length,
    ahead: me !== null && index > 0 ? entries[index - 1]! : null,
  };
}

/** 143 jogadores; `Player One` em 34º (ou na posição pedida). */
export function fullSeason(myPosition = 34): LeaderboardEntry[] {
  const top = ["mirella.deck", "tideturner_77", "Hexgate Ana"];
  return board(
    Array.from({ length: 143 }, (_, index) => {
      const games = 6 + ((index * 7) % 90);
      const wins = Math.round(games * (0.72 - index * 0.003));
      return {
        name:
          index === myPosition - 1
            ? ME
            : (top[index] ?? `duelist_${String(index + 1).padStart(3, "0")}`),
        rating: 2141 - index * 6,
        wins,
        losses: games - wins,
      };
    }),
  );
}

export function fewPlayers(): LeaderboardEntry[] {
  return board([
    { name: "mirella.deck", rating: 1548, wins: 6, losses: 3 },
    { name: "okafor", rating: 1531, wins: 4, losses: 3 },
    { name: LONG_NAME, rating: 1516, wins: 2, losses: 1 },
    { name: ME, rating: 1507, wins: 3, losses: 3 },
    { name: "lua.nova", rating: 1492, wins: 2, losses: 3 },
    { name: "Rook", rating: 1454, wins: 3, losses: 7, legend: null, lastMatchAt: null },
  ]);
}

export function twoPlayers(): LeaderboardEntry[] {
  return board([
    { name: "mirella.deck", rating: 1532, wins: 3, losses: 1 },
    { name: ME, rating: 1484, wins: 1, losses: 3 },
  ]);
}

export function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: { "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  });
}

/** Responde a API do leaderboard; o handler recebe a temporada pedida e o nº do pedido. */
export async function mockLeaderboard(
  page: Page,
  handler: (season: string, call: number, route: Route) => Promise<unknown> | unknown,
): Promise<void> {
  let calls = 0;
  await page.route("**/api/leaderboard**", async (route) => {
    calls += 1;
    const season = new URL(route.request().url()).searchParams.get("season") ?? SEASON;
    await handler(season, calls, route);
  });
}

/** Arte sem rede: os testes não buscam imagem em images.rifthunt.com. */
export async function stubCardArt(page: Page): Promise<void> {
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.route("**/_next/image**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: pixel }),
  );
}
