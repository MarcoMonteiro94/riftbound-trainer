import type { UserMatchDetail, UserMatchItem, UserStats } from "@/app/you/you-data";

export const SEASON = "2026-12";
export const SEASON_ENDS_AT = "2026-12-31T23:59:59.999Z";

export const ANNIE = "Annie - Dark Child";
export const JINX = "Jinx - Loose Cannon";
export const TEEMO = "Teemo - Swift Scout";
export const IRELIA = "Irelia - Blade Dancer";

/** Data local (fuso de quem lê) em ISO, para rótulos previsíveis. */
export const localIso = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

export const STATS_FIXTURE: UserStats = {
  season: SEASON,
  seasonEndsAt: SEASON_ENDS_AT,
  seasons: ["2026-12", "2026-11"],
  totals: { games: 65, wins: 39, losses: 26 },
  streak: { kind: "win", length: 2 },
  // Mais recente primeiro.
  last10: ["win", "win", "loss", "win", "loss", "loss", "loss", "loss", "loss", "win"],
  legends: [
    { legend: ANNIE, games: 35, wins: 20, losses: 15, lastDeckName: "Annie, Dark Child" },
    { legend: JINX, games: 16, wins: 11, losses: 5, lastDeckName: "Jinx burn v3" },
    { legend: TEEMO, games: 3, wins: 3, losses: 0, lastDeckName: "Mushroom season" },
  ],
  ranked: {
    season: SEASON,
    position: 34,
    points: 1688,
    peak: 1702,
    wins: 30,
    losses: 20,
    games: 50,
    final: false,
  },
  points: [
    {
      id: "p1",
      season: SEASON,
      date: localIso(12, 1, 10),
      before: 1500,
      after: 1486,
      result: "loss",
      yourLegend: ANNIE,
      opponentLegend: IRELIA,
      opponentName: "okafor",
    },
    {
      id: "p2",
      season: SEASON,
      date: localIso(12, 9, 11),
      before: 1486,
      after: 1676,
      result: "win",
      yourLegend: JINX,
      opponentLegend: IRELIA,
      opponentName: null,
    },
    {
      id: "p3",
      season: SEASON,
      date: localIso(12, 22, 15, 19),
      before: 1676,
      after: 1688,
      result: "win",
      yourLegend: ANNIE,
      opponentLegend: IRELIA,
      opponentName: "juke.box",
    },
  ],
  previous: null,
};

export const MATCH_FIXTURE: UserMatchItem = {
  matchId: "10000000-0000-4000-8000-000000000001",
  mode: "ranked",
  result: "win",
  opponent: { displayName: "juke.box", legend: IRELIA },
  yourDeck: {
    name: "Annie, Dark Child",
    legend: ANNIE,
    champion: "Annie - Fiery",
    source: "saved",
  },
  opponentDeck: { legend: IRELIA, champion: "Irelia - Fervent" },
  durationMs: 22 * 60_000,
  startedAt: localIso(12, 22, 14, 57),
  finishedAt: localIso(12, 22, 15, 19),
  reason: "victory",
  ratingDelta: 12,
  season: SEASON,
  score: { you: 8, opponent: 6 },
  turns: 11,
  hasReplay: false,
};

export const DETAIL_FIXTURE: UserMatchDetail = {
  ...MATCH_FIXTURE,
  ratings: {
    you: { before: 1676, after: 1688 },
    opponent: { before: 1600, after: 1588 },
  },
  details: {
    firstPlayer: "opponent",
    battlefields: { you: "Zaun Warrens", opponent: "Ruined Monastery" },
    openingHand: ["Traveling Merchant", "Tideturner", "Rebuke", "Gust"],
    mulliganCount: 1,
    points: { before: 1676, after: 1688 },
    deckExists: true,
  },
};

/** Partida antiga: sem placar, turnos nem detalhes (#1282). */
export const OLD_MATCH_FIXTURE: UserMatchItem = {
  ...MATCH_FIXTURE,
  matchId: "10000000-0000-4000-8000-000000000002",
  result: "loss",
  durationMs: 26 * 60_000,
  ratingDelta: -11,
  score: null,
  turns: null,
};

/** Lista de N partidas com ids distintos, todas vitórias do Annie. */
export function matchList(count: number, from = 0): UserMatchItem[] {
  return Array.from({ length: count }, (_, index) => ({
    ...MATCH_FIXTURE,
    matchId: `30000000-0000-4000-8000-${String(from + index + 1).padStart(12, "0")}`,
    opponent: { displayName: `Rival ${from + index + 1}`, legend: IRELIA },
  }));
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
