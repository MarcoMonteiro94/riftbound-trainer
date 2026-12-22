/**
 * Contrato E2E autenticado das APIs do usuário (S6, #1100): sessão real
 * contra o mock Supabase, banco local de teste (nunca produção) com partidas
 * casual/ranked, empates de timestamp no cursor, filtros de período/modo,
 * isolamento entre contas, detalhe participante-only, fallback "Player" e
 * ausência de e-mail/account UUID. Usa duas contas extras (sem colidir com o
 * leaderboard E2E, que semeia o perfil Ranked da temporada corrente).
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { AUTH_STATE_PATHS, E2E_EXTRA_ACCOUNTS } from "./support/auth-state";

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

const dbUrl = localDatabaseUrl();
test.skip(
  dbUrl === null,
  "Me stats E2E needs a local test Postgres in DATABASE_URL (never production).",
);

const VIEWER = E2E_EXTRA_ACCOUNTS[11]!;
const OPPONENT = E2E_EXTRA_ACCOUNTS[10]!;
const VIEWER_STATE = AUTH_STATE_PATHS[12]!;
const OPPONENT_STATE = AUTH_STATE_PATHS[11]!;
const NO_PROFILE_ID = "a9000000-0000-4000-8000-000000000001";
const SAVED_DECK_ID = "f1100000-0000-4000-8000-000000000001";

const M_TIE_1 = "e1100000-0000-4000-8000-000000000001";
const M_TIE_2 = "e1100000-0000-4000-8000-000000000002";
const M_RANKED = "e1100000-0000-4000-8000-000000000003";
const M_OLD = "e1100000-0000-4000-8000-000000000004";
const M_FALLBACK = "e1100000-0000-4000-8000-000000000005";
const M_FOREIGN = "e1100000-0000-4000-8000-000000000006";

const DAY = 86_400_000;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const VIEWER_EMAIL = VIEWER.email;
const OPPONENT_EMAIL = OPPONENT.email;

let sql: postgres.Sql | null = null;
let season = "";
let oldSeason = "";

interface SeedDeck {
  readonly source: "starter" | "saved" | "custom";
  readonly deckId: string | null;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

const VIEWER_STARTER: SeedDeck = {
  source: "starter",
  deckId: null,
  name: "Viewer Starter",
  legend: "Annie",
  champion: "Annie",
};
const VIEWER_CUSTOM: SeedDeck = {
  source: "custom",
  deckId: null,
  name: "Viewer Custom",
  legend: "Annie",
  champion: "Annie",
};
const VIEWER_SAVED_OLD: SeedDeck = {
  source: "saved",
  deckId: SAVED_DECK_ID,
  name: "Viewer Saved Old",
  legend: "Annie",
  champion: "Annie",
};
const VIEWER_SAVED_NEW: SeedDeck = {
  source: "saved",
  deckId: SAVED_DECK_ID,
  name: "Viewer Saved New",
  legend: "Annie",
  champion: "Annie",
};
const RIVAL_DECK: SeedDeck = {
  source: "custom",
  deckId: null,
  name: "Rival Deck",
  legend: "Garen",
  champion: "Garen",
};
const NO_PROFILE_DECK: SeedDeck = {
  source: "custom",
  deckId: null,
  name: "No Profile Deck",
  legend: "Garen",
  champion: "Garen",
};

interface SeedMatch {
  readonly id: string;
  readonly mode: "casual" | "ranked";
  readonly matchSeason: string;
  readonly finishedAt: number;
  readonly durationMs: number;
  readonly reason: "victory" | "concede";
  readonly winnerSeat: "p1" | "p2";
  readonly p1AccountId: string;
  readonly p2AccountId: string;
  readonly winnerAccountId: string;
  readonly p1Deck: SeedDeck;
  readonly p2Deck: SeedDeck;
}

async function seed(): Promise<void> {
  if (sql === null) return;
  const now = Date.now();
  const date = new Date(now);
  const seasonStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const step = Math.max(1, Math.min(1_000, Math.floor((now - seasonStart) / 6)));
  const base = Math.max(seasonStart, now - 5 * step);
  const tieTime = Math.min(now, base + step);
  const fallbackTime = Math.min(now, base + 3 * step);
  const rankedTime = base;
  const foreignTime = Math.min(now, base + 2 * step);
  const oldTime = now - 60 * DAY;

  season = new Date(tieTime).toISOString().slice(0, 7);
  oldSeason = new Date(oldTime).toISOString().slice(0, 7);

  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${VIEWER.id}, ${VIEWER.email}, '{}'::jsonb),
      (${OPPONENT.id}, ${OPPONENT.email}, '{}'::jsonb)
    on conflict (id) do nothing`;
  await sql`
    insert into profiles (id, display_name) values
      (${VIEWER.id}, 'E2E Viewer'),
      (${OPPONENT.id}, 'E2E Rival')
    on conflict (id) do update set display_name = excluded.display_name`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion)
    values (${SAVED_DECK_ID}, ${VIEWER.id}, 'Viewer Saved New', 'Annie', 'Annie')
    on conflict (id) do nothing`;

  const matches: SeedMatch[] = [
    {
      id: M_TIE_1,
      mode: "casual",
      matchSeason: season,
      finishedAt: tieTime,
      durationMs: 40_000,
      reason: "victory",
      winnerSeat: "p1",
      p1AccountId: VIEWER.id,
      p2AccountId: OPPONENT.id,
      winnerAccountId: VIEWER.id,
      p1Deck: VIEWER_SAVED_OLD,
      p2Deck: RIVAL_DECK,
    },
    {
      id: M_TIE_2,
      mode: "casual",
      matchSeason: season,
      finishedAt: tieTime,
      durationMs: 50_000,
      reason: "victory",
      winnerSeat: "p2",
      p1AccountId: OPPONENT.id,
      p2AccountId: VIEWER.id,
      winnerAccountId: VIEWER.id,
      p1Deck: RIVAL_DECK,
      p2Deck: VIEWER_SAVED_NEW,
    },
    {
      id: M_RANKED,
      mode: "ranked",
      matchSeason: season,
      finishedAt: rankedTime,
      durationMs: 120_000,
      reason: "concede",
      winnerSeat: "p2",
      p1AccountId: OPPONENT.id,
      p2AccountId: VIEWER.id,
      winnerAccountId: VIEWER.id,
      p1Deck: RIVAL_DECK,
      p2Deck: VIEWER_SAVED_NEW,
    },
    {
      id: M_FALLBACK,
      mode: "casual",
      matchSeason: season,
      finishedAt: fallbackTime,
      durationMs: 30_000,
      reason: "victory",
      winnerSeat: "p1",
      p1AccountId: VIEWER.id,
      p2AccountId: NO_PROFILE_ID,
      winnerAccountId: VIEWER.id,
      p1Deck: VIEWER_STARTER,
      p2Deck: NO_PROFILE_DECK,
    },
    {
      id: M_OLD,
      mode: "casual",
      matchSeason: oldSeason,
      finishedAt: oldTime,
      durationMs: 60_000,
      reason: "victory",
      winnerSeat: "p2",
      p1AccountId: VIEWER.id,
      p2AccountId: OPPONENT.id,
      winnerAccountId: OPPONENT.id,
      p1Deck: VIEWER_CUSTOM,
      p2Deck: RIVAL_DECK,
    },
    {
      id: M_FOREIGN,
      mode: "casual",
      matchSeason: season,
      finishedAt: foreignTime,
      durationMs: 20_000,
      reason: "victory",
      winnerSeat: "p1",
      p1AccountId: OPPONENT.id,
      p2AccountId: NO_PROFILE_ID,
      winnerAccountId: OPPONENT.id,
      p1Deck: RIVAL_DECK,
      p2Deck: NO_PROFILE_DECK,
    },
  ];

  for (const [index, match] of matches.entries()) {
    const roomId = `e1200000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    const startedAt = new Date(match.finishedAt - match.durationMs);
    const finishedAt = new Date(match.finishedAt);
    await sql`
      insert into match_history (
        match_id, room_id, rematch_of, mode, season, started_at, finished_at, duration_ms,
        end_reason, winner_seat, p1_account_id, p2_account_id, winner_account_id,
        p1_deck_source, p1_deck_id, p1_deck_name, p1_legend, p1_champion,
        p2_deck_source, p2_deck_id, p2_deck_name, p2_legend, p2_champion, created_at
      ) values (
        ${match.id}, ${roomId}, null, ${match.mode}, ${match.matchSeason}, ${startedAt},
        ${finishedAt}, ${match.durationMs}, ${match.reason}, ${match.winnerSeat},
        ${match.p1AccountId}, ${match.p2AccountId}, ${match.winnerAccountId},
        ${match.p1Deck.source}, ${match.p1Deck.deckId}, ${match.p1Deck.name},
        ${match.p1Deck.legend}, ${match.p1Deck.champion},
        ${match.p2Deck.source}, ${match.p2Deck.deckId}, ${match.p2Deck.name},
        ${match.p2Deck.legend}, ${match.p2Deck.champion}, ${finishedAt}
      )
      on conflict (match_id) do nothing`;
  }

  await sql`
    insert into ranked_matches (
      match_id, season, account_p1, account_p2, winner_seat, winner_account_id,
      reason, p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after
    ) values (
      ${M_RANKED}, ${season}, ${OPPONENT.id}, ${VIEWER.id}, 'p2', ${VIEWER.id},
      'concede', 1400, 1384, 1320, 1336
    )
    on conflict (match_id) do nothing`;
  await sql`
    update match_history set
      first_player = 'p1',
      turns = 12,
      p1_score = 4,
      p2_score = 8,
      p1_battlefield = 'Zaun Warrens',
      p2_battlefield = 'Minefield',
      p1_opening_hand = '["SECRET RIVAL CARD"]'::jsonb,
      p2_opening_hand = '["Flash", "Soulgorger"]'::jsonb,
      p1_mulligan_returned = '[]'::jsonb,
      p2_mulligan_returned = '["Flash"]'::jsonb,
      p1_hand_kept = '["SECRET RIVAL CARD"]'::jsonb,
      p2_hand_kept = '["Soulgorger", "Tideturner"]'::jsonb,
      details_recorded_at = finished_at
    where match_id = ${M_RANKED}`;
}

test.beforeAll(async () => {
  if (dbUrl === null) return;
  sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  await seed();
});

test.afterAll(async () => {
  await sql?.end();
});

function baseUrl(): string {
  return test.info().project.use.baseURL as string;
}

async function authedContext(browser: Browser, storageState: string) {
  return browser.newContext({ baseURL: baseUrl(), storageState });
}

test("guests get 401 unauthorized JSON from all /api/me routes", async ({ browser }) => {
  const guest = await browser.newContext({ baseURL: baseUrl() });
  await guest.clearCookies();
  try {
    for (const path of ["/api/me/stats", "/api/me/matches", `/api/me/matches/${M_TIE_1}`]) {
      const response = await guest.request.get(path);
      expect(response.status(), path).toBe(401);
      expect(await response.json()).toMatchObject({ error: "unauthorized" });
      expect(response.headers()["cache-control"]).toBe("no-store");
    }
  } finally {
    await guest.close();
  }
});

test("signed-in viewer gets own stats/matches/detail with cursor ties, filters and account isolation", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const viewerContext = await authedContext(browser, VIEWER_STATE);
  const opponentContext = await authedContext(browser, OPPONENT_STATE);
  try {
    const api = viewerContext.request;

    // Stats: all-time totals, streak, top decks by snapshot, no ranked profile seeded.
    const statsResponse = await api.get(`/api/me/stats?accountId=${OPPONENT.id}`);
    expect(statsResponse.status()).toBe(200);
    expect(statsResponse.headers()["cache-control"]).toBe("no-store");
    const stats = (await statsResponse.json()) as {
      games: number;
      wins: number;
      losses: number;
      winRate: number;
      streak: { kind: string; length: number };
      byMode: {
        casual: { games: number; wins: number; losses: number; winRate: number };
        ranked: { games: number; wins: number; losses: number; winRate: number };
      };
      ranked: unknown;
      topDecks: Record<string, unknown>[];
      season: string;
      seasonEndsAt?: string;
      seasons: string[];
      totals: { games: number; wins: number; losses: number; winRate: number };
      last10: string[];
      legends: {
        legend: string;
        games: number;
        wins: number;
        losses: number;
        lastDeckName: string;
      }[];
      points: {
        id: string;
        season: string;
        before: number;
        after: number;
        result: string;
        yourLegend: string;
        opponentLegend: string;
        opponentName: string | null;
      }[];
      previous: unknown;
    };
    expect(stats).toMatchObject({
      games: 5,
      wins: 4,
      losses: 1,
      streak: { kind: "win", length: 4 },
      byMode: {
        casual: { games: 4, wins: 3, losses: 1 },
        ranked: { games: 1, wins: 1, losses: 0 },
      },
      ranked: null,
    });
    expect(stats.winRate).toBeCloseTo(0.8);
    expect(stats).toMatchObject({
      season,
      seasons: [season, oldSeason].sort().reverse(),
      totals: { games: 4, wins: 4, losses: 0, winRate: 1 },
      last10: ["win", "win", "win", "win"],
      legends: [{ legend: "Annie", games: 4, wins: 4, losses: 0, lastDeckName: "Viewer Starter" }],
      previous: null,
      ranked: null,
    });
    expect(stats.points).toHaveLength(1);
    expect(stats.points[0]).toMatchObject({
      id: M_RANKED,
      season,
      before: 1320,
      after: 1336,
      result: "win",
      yourLegend: "Annie",
      opponentLegend: "Garen",
      opponentName: "E2E Rival",
    });
    expect(stats.seasonEndsAt).toMatch(ISO_PATTERN);
    expect(stats.byMode.casual.winRate).toBeCloseTo(0.75);
    expect(stats.byMode.ranked.winRate).toBe(1);
    expect(stats.topDecks).toHaveLength(3);
    expect(stats.topDecks[0]).toMatchObject({
      deckSource: "saved",
      deckId: SAVED_DECK_ID,
      deckName: "Viewer Saved New",
      legend: "Annie",
      champion: "Annie",
      games: 3,
      wins: 3,
      losses: 0,
      lowSample: true,
    });
    expect(stats.topDecks[1]).toMatchObject({
      deckSource: "starter",
      deckName: "Viewer Starter",
      games: 1,
      wins: 1,
      losses: 0,
      lowSample: true,
    });
    expect(stats.topDecks[2]).toMatchObject({
      deckSource: "custom",
      deckName: "Viewer Custom",
      games: 1,
      wins: 0,
      losses: 1,
      lowSample: true,
    });
    const statsText = JSON.stringify(stats);
    for (const account of [VIEWER.id, OPPONENT.id, NO_PROFILE_ID]) {
      expect(statsText).not.toContain(account);
    }
    expect(statsText).not.toContain(VIEWER_EMAIL);
    expect(statsText).not.toContain(OPPONENT_EMAIL);
    expect(statsText).not.toContain("@");

    const pastResponse = await api.get(`/api/me/stats?season=${oldSeason}`);
    expect(pastResponse.status()).toBe(200);
    const pastStats = (await pastResponse.json()) as Record<string, unknown>;
    expect(pastStats).toMatchObject({
      season: oldSeason,
      totals: { games: 1, wins: 0, losses: 1 },
      previous: null,
    });
    expect(pastStats).not.toHaveProperty("seasonEndsAt");

    // Matches list: newest first, deterministic tie order, compact projections.
    const listResponse = await api.get(`/api/me/matches?accountId=${OPPONENT.id}`);
    expect(listResponse.status()).toBe(200);
    expect(listResponse.headers()["cache-control"]).toBe("no-store");
    const list = (await listResponse.json()) as {
      items: {
        matchId: string;
        mode: string;
        result: string;
        opponent: { displayName: string; legend: string } | null;
        yourDeck: Record<string, unknown>;
        opponentDeck: Record<string, unknown>;
        score: { you: number; opponent: number } | null;
        turns: number | null;
        durationMs: number;
        startedAt: string;
        finishedAt: string;
        reason: string;
        ratingDelta: number | null;
        season: string;
      }[];
      nextCursor: string | null;
    };
    expect(list.items.map((item) => item.matchId)).toEqual([
      M_FALLBACK,
      M_TIE_2,
      M_TIE_1,
      M_RANKED,
      M_OLD,
    ]);
    expect(list.nextCursor).toBeNull();
    expect(list.items[0]).toMatchObject({
      matchId: M_FALLBACK,
      mode: "casual",
      result: "win",
      opponent: null,
      yourDeck: {
        name: "Viewer Starter",
        legend: "Annie",
        champion: "Annie",
        source: "starter",
      },
      opponentDeck: { legend: "Garen", champion: "Garen" },
      score: null,
      turns: null,
      durationMs: 30_000,
      reason: "victory",
      ratingDelta: null,
      season,
    });
    expect(list.items[0]?.startedAt).toMatch(ISO_PATTERN);
    expect(list.items[0]?.finishedAt).toMatch(ISO_PATTERN);
    expect(Object.keys(list.items[1]!.yourDeck).sort()).toEqual([
      "champion",
      "legend",
      "name",
      "source",
    ]);
    expect(Object.keys(list.items[1]!.opponentDeck).sort()).toEqual(["champion", "legend"]);
    expect(list.items[1]).toMatchObject({
      matchId: M_TIE_2,
      result: "win",
      opponent: { displayName: "E2E Rival", legend: "Garen" },
      yourDeck: {
        name: "Viewer Saved New",
        legend: "Annie",
        champion: "Annie",
        source: "saved",
      },
      opponentDeck: { legend: "Garen", champion: "Garen" },
      durationMs: 50_000,
      reason: "victory",
      ratingDelta: null,
      season,
    });
    expect(list.items[2]).toMatchObject({
      matchId: M_TIE_1,
      result: "win",
      opponent: { displayName: "E2E Rival", legend: "Garen" },
      yourDeck: { name: "Viewer Saved Old", source: "saved" },
      ratingDelta: null,
    });
    expect(list.items[3]).toMatchObject({
      matchId: M_RANKED,
      mode: "ranked",
      result: "win",
      reason: "concede",
      ratingDelta: 16,
      opponent: { displayName: "E2E Rival", legend: "Garen" },
      score: { you: 8, opponent: 4 },
      turns: 12,
    });
    expect(list.items[4]).toMatchObject({
      matchId: M_OLD,
      result: "loss",
      yourDeck: { name: "Viewer Custom", source: "custom" },
    });
    const listText = JSON.stringify(list);
    for (const account of [VIEWER.id, OPPONENT.id, NO_PROFILE_ID]) {
      expect(listText).not.toContain(account);
    }
    expect(listText).not.toContain(VIEWER_EMAIL);
    expect(listText).not.toContain(OPPONENT_EMAIL);
    expect(listText).not.toContain(SAVED_DECK_ID);
    expect(listText).not.toContain("accountId");
    expect(listText).not.toContain("Rival Deck");
    expect(listText).not.toContain("No Profile Deck");
    expect(listText).not.toContain("SECRET RIVAL CARD");

    // Filters: mode, 30d window, current and explicit past season.
    const ids = async (query: string): Promise<string[]> => {
      const response = await api.get(`/api/me/matches${query}`);
      expect(response.status(), query).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      return ((await response.json()) as { items: { matchId: string }[] }).items.map(
        (item) => item.matchId,
      );
    };
    expect(await ids("?mode=ranked")).toEqual([M_RANKED]);
    expect(await ids("?mode=casual")).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_OLD]);
    expect(await ids("?period=30d")).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_RANKED]);
    expect(await ids("?period=season")).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_RANKED]);
    expect(await ids(`?period=season&season=${oldSeason}`)).toEqual([M_OLD]);
    expect(await ids(`?season=${oldSeason}`)).toEqual([M_OLD]);
    expect(await ids("?season=all")).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_RANKED, M_OLD]);
    expect(await ids("?legend=Annie")).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_RANKED, M_OLD]);
    expect(await ids("?legend=Garen")).toEqual([]);
    const badLegend = await api.get("/api/me/matches?legend=%20");
    expect(badLegend.status()).toBe(400);
    expect(await badLegend.json()).toEqual({
      error: "invalid_request",
      message: "Legend must be a non-empty value.",
    });

    // Cursor pagination with limit 1 crosses a finished_at tie without duplicates or gaps.
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const query = cursor === null ? "?limit=1" : `?limit=1&cursor=${encodeURIComponent(cursor)}`;
      const response = await api.get(`/api/me/matches${query}`);
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      const body = (await response.json()) as {
        items: { matchId: string }[];
        nextCursor: string | null;
      };
      expect(body.items).toHaveLength(1);
      seen.push(...body.items.map((item) => item.matchId));
      if (body.nextCursor === null) break;
      cursor = body.nextCursor;
    }
    expect(seen).toEqual([M_FALLBACK, M_TIE_2, M_TIE_1, M_RANKED, M_OLD]);

    // Invalid query params are 400 invalid_request with no-store.
    for (const query of [
      "mode=other",
      "period=1y",
      "period=all&season=2026-13",
      "period=season&season=0000-01",
      "limit=0",
      "limit=101",
      "cursor=bad",
    ]) {
      const response = await api.get(`/api/me/matches?${query}`);
      expect(response.status(), query).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_request" });
      expect(response.headers()["cache-control"]).toBe("no-store");
    }

    // Cursor timestamps: end of year 9999 is accepted; year 10000+ is 400, never 500.
    const cursorFor = (t: number): string =>
      Buffer.from(JSON.stringify({ v: 1, t, m: "10000000-0000-4000-8000-000000000001" })).toString(
        "base64url",
      );
    const lastRepresentable = await api.get(
      `/api/me/matches?cursor=${encodeURIComponent(cursorFor(253402300799999))}`,
    );
    expect(lastRepresentable.status()).toBe(200);
    expect(lastRepresentable.headers()["cache-control"]).toBe("no-store");
    expect(await lastRepresentable.json()).toMatchObject({
      nextCursor: null,
      items: [
        { matchId: M_FALLBACK },
        { matchId: M_TIE_2 },
        { matchId: M_TIE_1 },
        { matchId: M_RANKED },
        { matchId: M_OLD },
      ],
    });
    for (const t of [253402300800000, 8640000000000000]) {
      const response = await api.get(`/api/me/matches?cursor=${encodeURIComponent(cursorFor(t))}`);
      expect(response.status(), String(t)).toBe(400);
      expect(response.headers()["cache-control"]).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "invalid_request",
        message: "Invalid cursor.",
      });
    }

    // Detail: ranked ratings before/after, casual without ratings, participant-only 404.
    const detailResponse = await api.get(`/api/me/matches/${M_RANKED}`);
    expect(detailResponse.status()).toBe(200);
    expect(detailResponse.headers()["cache-control"]).toBe("no-store");
    const detail = (await detailResponse.json()) as Record<string, unknown>;
    expect(detail).toMatchObject({
      matchId: M_RANKED,
      mode: "ranked",
      result: "win",
      opponent: { displayName: "E2E Rival", legend: "Garen" },
      yourDeck: {
        name: "Viewer Saved New",
        legend: "Annie",
        champion: "Annie",
        source: "saved",
      },
      opponentDeck: { legend: "Garen", champion: "Garen" },
      score: { you: 8, opponent: 4 },
      turns: 12,
      details: {
        firstPlayer: "opponent",
        battlefields: { you: "Minefield", opponent: "Zaun Warrens" },
        openingHand: ["Flash", "Soulgorger"],
        mulliganCount: 1,
        points: { before: 1320, after: 1336 },
        deckExists: true,
      },
      durationMs: 120_000,
      reason: "concede",
      ratingDelta: 16,
      season,
      ratings: {
        you: { before: 1320, after: 1336 },
        opponent: { before: 1400, after: 1384 },
      },
    });
    expect(detail.startedAt).toMatch(ISO_PATTERN);
    expect(detail.finishedAt).toMatch(ISO_PATTERN);
    const detailText = JSON.stringify(detail);
    for (const account of [VIEWER.id, OPPONENT.id, NO_PROFILE_ID]) {
      expect(detailText).not.toContain(account);
    }
    expect(detailText).not.toContain(SAVED_DECK_ID);
    expect(detailText).not.toContain(VIEWER_EMAIL);
    expect(detailText).not.toContain(OPPONENT_EMAIL);
    for (const key of ["intents", "log", "deckLists", "p1DeckId", "accountId", "roomId"]) {
      expect(detailText).not.toContain(key);
    }
    expect(detailText).not.toContain("SECRET RIVAL CARD");
    expect(detailText).not.toContain("Rival Deck");

    const casualDetail = await api.get(`/api/me/matches/${M_FALLBACK}`);
    expect(casualDetail.status()).toBe(200);
    expect(await casualDetail.json()).toMatchObject({
      matchId: M_FALLBACK,
      mode: "casual",
      opponent: null,
      score: null,
      turns: null,
      details: null,
      ratingDelta: null,
      ratings: null,
    });

    for (const id of [M_FOREIGN, "not-a-uuid"]) {
      const response = await api.get(`/api/me/matches/${id}`);
      expect(response.status(), id).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
      expect(response.headers()["cache-control"]).toBe("no-store");
    }

    // Second account: sees only its own matches; foreign detail is 404 and viewer's is not.
    const opponentApi = opponentContext.request;
    const opponentList = await opponentApi.get(`/api/me/matches?accountId=${VIEWER.id}`);
    expect(opponentList.status()).toBe(200);
    const opponentItems = (
      (await opponentList.json()) as { items: { matchId: string }[] }
    ).items.map((item) => item.matchId);
    expect(opponentItems).toContain(M_FOREIGN);
    expect(opponentItems).not.toContain(M_FALLBACK);
    expect((await opponentApi.get(`/api/me/matches/${M_FALLBACK}`)).status()).toBe(404);
    const opponentRanked = await opponentApi.get(`/api/me/matches/${M_RANKED}`);
    expect(opponentRanked.status()).toBe(200);
    expect(await opponentRanked.json()).toMatchObject({
      result: "loss",
      ratingDelta: -16,
      ratings: {
        you: { before: 1400, after: 1384 },
        opponent: { before: 1320, after: 1336 },
      },
    });
  } finally {
    await viewerContext.close();
    await opponentContext.close();
  }
});
