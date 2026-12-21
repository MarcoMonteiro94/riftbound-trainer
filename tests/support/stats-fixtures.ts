/**
 * Fixtures puras de estatísticas (S5, #1049) para os testes unitários, DB e
 * E2E: contas de teste, deck salvo, partidas de histórico, perfis/partidas
 * ranked e a ordem esperada no leaderboard. Sem banco, sem produção.
 */
import { randomUUID } from "node:crypto";
import type { DeckMeta } from "../../src/lib/sim/online/decks";
import type { MatchHistoryInput } from "../../src/lib/sim/online/history";

export const STATS_SEED_DEFAULT_SEASON = "2000-01";
const SEASON_PATTERN = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

export interface StatsSeedAccount {
  readonly id: string;
  readonly email: string;
  /** `null` testa o fallback "Player" do leaderboard. */
  readonly displayName: string | null;
}

export interface StatsSeedIdentifiers {
  readonly season: string;
  readonly suffix: string;
  readonly accounts: {
    readonly player: StatsSeedAccount;
    readonly rival: StatsSeedAccount;
    readonly fallback: StatsSeedAccount;
  };
  readonly savedDeckId: string;
  readonly matchIds: {
    readonly casual: string;
    readonly ranked: string;
  };
  readonly roomIds: {
    readonly casual: string;
    readonly ranked: string;
  };
}

export interface StatsSavedDeckFixture {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly cards: readonly {
    readonly cardName: string;
    readonly slot: "main" | "rune" | "battlefield";
    readonly count: number;
  }[];
}

export interface StatsRankedProfileFixture {
  readonly accountId: string;
  readonly season: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

export interface StatsRankedMatchFixture {
  readonly matchId: string;
  readonly season: string;
  readonly accountP1: string;
  readonly accountP2: string;
  readonly winnerSeat: "p1" | "p2";
  readonly winnerAccountId: string;
  readonly reason: "concede" | "victory";
  readonly p1RatingBefore: number;
  readonly p1RatingAfter: number;
  readonly p2RatingBefore: number;
  readonly p2RatingAfter: number;
  readonly createdAt: Date;
}

export interface StatsSeedData {
  readonly ids: StatsSeedIdentifiers;
  readonly savedDeck: StatsSavedDeckFixture;
  readonly history: readonly MatchHistoryInput[];
  readonly rankedProfiles: readonly StatsRankedProfileFixture[];
  readonly rankedMatch: StatsRankedMatchFixture;
  /** Leaderboard esperado: rating desc, jogos desc, id asc (nomes públicos). */
  readonly leaderboardOrder: readonly {
    readonly displayName: string;
    readonly rating: number;
    readonly games: number;
    readonly wins: number;
    readonly losses: number;
  }[];
}

export const STATS_PLAYER_STARTER: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};

export const STATS_RIVAL_LEGEND = "Garen - Might of Demacia";
export const STATS_RIVAL_CHAMPION = "Garen - Commander";
export const STATS_RIVAL_SAVED_DECK_NAME = "Stats Rival Deck";

function parseSeason(season: string): { readonly year: number; readonly month: number } {
  if (!SEASON_PATTERN.test(season)) {
    throw new Error(`Stats test season must use YYYY-MM (got "${season}")`);
  }
  const [year, month] = season.split("-").map(Number);
  return { year: year!, month: month! };
}

/** Mid-month UTC anchor so all fixture timestamps stay inside the season. */
export function statsSeasonTimestamp(season: string, offsetMs = 0, day = 15, hour = 12): number {
  const { year, month } = parseSeason(season);
  return Date.UTC(year, month - 1, day, hour, 0, 0) + offsetMs;
}

/** Random past UTC season (1901-1999) so parallel E2E seeds never share a board. */
export function randomPastStatsSeason(random: () => number = Math.random): string {
  const year = 1901 + Math.floor(random() * 99);
  const month = 1 + Math.floor(random() * 12);
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function createStatsSeedIdentifiers(
  season: string = STATS_SEED_DEFAULT_SEASON,
): StatsSeedIdentifiers {
  parseSeason(season);
  const suffix = randomUUID().slice(0, 8);
  const account = (key: string, displayName: string | null): StatsSeedAccount => ({
    id: randomUUID(),
    email: `stats-${key}-${suffix}@test.local`,
    displayName,
  });
  return {
    season,
    suffix,
    accounts: {
      player: account("player", "Stats Player"),
      rival: account("rival", "Stats Rival"),
      fallback: account("fallback", null),
    },
    savedDeckId: randomUUID(),
    matchIds: { casual: randomUUID(), ranked: randomUUID() },
    roomIds: { casual: randomUUID(), ranked: randomUUID() },
  };
}

export function buildStatsSeedData(season: string = STATS_SEED_DEFAULT_SEASON): StatsSeedData {
  const ids = createStatsSeedIdentifiers(season);
  const { player, rival, fallback } = ids.accounts;
  const savedDeck: StatsSavedDeckFixture = {
    id: ids.savedDeckId,
    ownerId: rival.id,
    name: STATS_RIVAL_SAVED_DECK_NAME,
    legend: STATS_RIVAL_LEGEND,
    champion: STATS_RIVAL_CHAMPION,
    cards: [
      { cardName: "Garen - Rugged", slot: "main", count: 2 },
      { cardName: "Garen - Commander", slot: "main", count: 1 },
      { cardName: "Daring Poro", slot: "main", count: 3 },
      { cardName: "Body Rune", slot: "rune", count: 6 },
      { cardName: "Order Rune", slot: "rune", count: 6 },
      { cardName: "Trifarian War Camp", slot: "battlefield", count: 1 },
    ],
  };
  const savedDeckMeta: DeckMeta = {
    source: "saved",
    deckId: ids.savedDeckId,
    name: savedDeck.name,
    legend: savedDeck.legend,
    champion: savedDeck.champion,
  };

  const casualStart = statsSeasonTimestamp(season);
  const casualEnd = casualStart + 120_000;
  const rankedStart = statsSeasonTimestamp(season, 200_000);
  const rankedEnd = rankedStart + 180_000;

  const history: MatchHistoryInput[] = [
    {
      matchId: ids.matchIds.casual,
      roomId: ids.roomIds.casual,
      rematchOf: null,
      mode: "casual",
      season,
      startedAt: casualStart,
      finishedAt: casualEnd,
      durationMs: casualEnd - casualStart,
      endReason: "victory",
      winnerSeat: "p1",
      p1AccountId: player.id,
      p2AccountId: rival.id,
      winnerAccountId: player.id,
      p1Deck: STATS_PLAYER_STARTER,
      p2Deck: savedDeckMeta,
      createdAt: casualEnd,
    },
    {
      matchId: ids.matchIds.ranked,
      roomId: ids.roomIds.ranked,
      rematchOf: null,
      mode: "ranked",
      season,
      startedAt: rankedStart,
      finishedAt: rankedEnd,
      durationMs: rankedEnd - rankedStart,
      endReason: "concede",
      winnerSeat: "p2",
      p1AccountId: rival.id,
      p2AccountId: player.id,
      winnerAccountId: player.id,
      p1Deck: savedDeckMeta,
      p2Deck: STATS_PLAYER_STARTER,
      createdAt: rankedEnd,
    },
  ];

  const rankedProfiles: StatsRankedProfileFixture[] = [
    {
      accountId: rival.id,
      season,
      rating: 1510,
      peakRating: 1540,
      games: 15,
      wins: 10,
      losses: 5,
    },
    {
      accountId: player.id,
      season,
      rating: 1420,
      peakRating: 1460,
      games: 12,
      wins: 7,
      losses: 5,
    },
    {
      accountId: fallback.id,
      season,
      rating: 1180,
      peakRating: 1210,
      games: 3,
      wins: 1,
      losses: 2,
    },
  ];

  const rankedMatch: StatsRankedMatchFixture = {
    matchId: ids.matchIds.ranked,
    season,
    accountP1: rival.id,
    accountP2: player.id,
    winnerSeat: "p2",
    winnerAccountId: player.id,
    reason: "concede",
    p1RatingBefore: 1526,
    p1RatingAfter: 1510,
    p2RatingBefore: 1404,
    p2RatingAfter: 1420,
    createdAt: new Date(rankedEnd),
  };

  return {
    ids,
    savedDeck,
    history,
    rankedProfiles,
    rankedMatch,
    leaderboardOrder: [
      { displayName: "Stats Rival", rating: 1510, games: 15, wins: 10, losses: 5 },
      { displayName: "Stats Player", rating: 1420, games: 12, wins: 7, losses: 5 },
      { displayName: "Player", rating: 1180, games: 3, wins: 1, losses: 2 },
    ],
  };
}
