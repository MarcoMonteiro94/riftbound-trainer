import type { LeaderboardPayload } from "@/lib/leaderboard";
import type { GlobalStatsPayload } from "@/lib/stats/global";

export const STATS_PAYLOAD: GlobalStatsPayload = {
  period: "season",
  season: "2031-03",
  mode: "all",
  currentSeason: "2031-03",
  periodLabel: "March 2031 (UTC)",
  totals: {
    matches: 25,
    activePlayers: 30,
    games: 50,
    wins: 25,
    losses: 25,
    winRate: 0.5,
    lowSample: false,
    notice: null,
  },
  byMode: {
    casual: { matches: 15, activePlayers: 20 },
    ranked: { matches: 10, activePlayers: 14 },
  },
  legends: [
    {
      legend: "Annie",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    },
  ],
  champions: [
    {
      champion: "Garen",
      games: 20,
      wins: 11,
      losses: 9,
      winRate: 0.55,
      lowSample: false,
      notice: null,
    },
  ],
  deckPairs: [
    {
      legend: "Annie",
      champion: "Garen",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    },
  ],
  topDecks: [
    {
      name: "Annie Starter",
      legend: "Annie",
      champion: "Garen",
      source: "starter",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    },
  ],
  rankedDistribution: {
    season: "2031-03",
    totalPlayers: 4,
    buckets: [
      { key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999, count: 0 },
      { key: "1000-1099", label: "1000–1099", minRating: 1000, maxRating: 1099, count: 0 },
      { key: "1100-1199", label: "1100–1199", minRating: 1100, maxRating: 1199, count: 0 },
      { key: "1200-1299", label: "1200–1299", minRating: 1200, maxRating: 1299, count: 0 },
      { key: "1300-1399", label: "1300–1399", minRating: 1300, maxRating: 1399, count: 4 },
      { key: "1400-1499", label: "1400–1499", minRating: 1400, maxRating: 1499, count: 0 },
      { key: "1500-1599", label: "1500–1599", minRating: 1500, maxRating: 1599, count: 0 },
      { key: "1600-plus", label: "1600+", minRating: 1600, maxRating: null, count: 0 },
    ],
  },
};

export const LEADERBOARD_PAYLOAD: LeaderboardPayload = {
  season: "2026-12",
  currentSeason: "2026-12",
  seasons: ["2026-12", "2025-11"],
  entries: [
    {
      rank: 1,
      displayName: "Rival Two",
      rating: 1500,
      peakRating: 1520,
      games: 15,
      wins: 10,
      losses: 5,
      provisional: false,
    },
    {
      rank: 2,
      displayName: "Player One",
      rating: 1350,
      peakRating: 1380,
      games: 12,
      wins: 8,
      losses: 4,
      provisional: false,
    },
  ],
  me: {
    rank: 2,
    displayName: "Player One",
    rating: 1350,
    peakRating: 1380,
    games: 12,
    wins: 8,
    losses: 4,
    provisional: false,
  },
};
