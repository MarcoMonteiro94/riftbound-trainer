import type { UserMatchDetail, UserMatchItem, UserStats } from "@/app/you/you-data";

export const STATS_FIXTURE: UserStats = {
  games: 12,
  wins: 8,
  losses: 4,
  winRate: 8 / 12,
  streak: { kind: "win", length: 2 },
  byMode: {
    casual: { games: 4, wins: 2, losses: 2, winRate: 0.5 },
    ranked: { games: 8, wins: 6, losses: 2, winRate: 0.75 },
  },
  ranked: {
    season: "2026-12",
    rating: 1350,
    peakRating: 1380,
    games: 8,
    wins: 6,
    losses: 2,
    rank: 2,
    provisional: false,
  },
  topDecks: [
    {
      deckSource: "saved",
      deckName: "Annie Burn",
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      games: 8,
      wins: 6,
      losses: 2,
    },
    {
      deckSource: "starter",
      deckName: "Garen Starter",
      legend: "Garen - Commander",
      champion: "Garen - Might of Demacia",
      games: 3,
      wins: 1,
      losses: 2,
    },
  ],
};

export const MATCH_FIXTURE: UserMatchItem = {
  matchId: "10000000-0000-4000-8000-000000000001",
  mode: "ranked",
  result: "win",
  opponent: { displayName: "Rival Two" },
  yourDeck: {
    name: "Annie Burn",
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    source: "saved",
  },
  opponentDeck: {
    name: "Garen Starter",
    legend: "Garen - Commander",
    champion: "Garen - Might of Demacia",
  },
  durationMs: 125000,
  startedAt: "2026-12-20T14:03:00.000Z",
  finishedAt: "2026-12-20T14:05:05.000Z",
  reason: "victory",
  ratingDelta: 16,
  season: "2026-12",
};

export const DETAIL_FIXTURE: UserMatchDetail = {
  ...MATCH_FIXTURE,
  ratings: {
    you: { before: 1350, after: 1366 },
    opponent: { before: 1500, after: 1484 },
  },
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
