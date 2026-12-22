import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMetaLegendDetail, getMetaOverview, type MetaStatsDb } from "@/lib/db/meta-stats";
import { recordMatchHistory, recordMatchHistoryDetails } from "@/lib/db/history";
import type { MatchHistoryDetailsInput, MatchHistoryInput } from "@/lib/sim/online";
import type { DeckMeta } from "@/lib/sim/online/decks";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";
import { metaLegendDetailSchema, metaOverviewSchema } from "@/lib/stats/meta-contract";
import { assertStatsTestDatabase } from "../support/stats-database";
import { seedLargeMetaDataset } from "../support/meta-stats-seed";
import { createTestDatabase, type TestDatabase } from "./support/test-database";

const url = assertStatsTestDatabase(process.env.DATABASE_URL).url;

const NOW = Date.UTC(2027, 0, 1, 0, 0, 0);
const UPDATED_AT = "2027-01-01T00:00:00.000Z";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const E = "55555555-5555-4555-8555-555555555555";
const F = "66666666-6666-4666-8666-666666666666";
const G = "77777777-7777-4777-8777-777777777777";
const ACCOUNTS = [A, B, C, D, E, F, G] as const;
const PLAYER_NAMES = ACCOUNTS.map((_, index) => `Secret Player ${index}`);
const PLAYER_EMAILS = ACCOUNTS.map((_, index) => `secret-player-${index}@elsewhere.test`);

const L1 = "Annie - Dark Child";
const L2 = "Garen - Might of Demacia";
const L3 = "Lux - Lady of Luminosity";

const M1 = "40000000-0000-4000-8000-000000000001";
const M2 = "40000000-0000-4000-8000-000000000002";
const M3 = "40000000-0000-4000-8000-000000000003";
const M4 = "40000000-0000-4000-8000-000000000004";
const M5 = "40000000-0000-4000-8000-000000000005";
const M6 = "40000000-0000-4000-8000-000000000006";
const M7 = "40000000-0000-4000-8000-000000000007";
const M8 = "40000000-0000-4000-8000-000000000008";
const M9 = "40000000-0000-4000-8000-000000000009";
const M10 = "40000000-0000-4000-8000-000000000010";
const DECK_NAMES = [
  "Secret Deck M1 P1",
  "Secret Deck M1 P2",
  "Secret Deck M2 P1",
  "Secret Deck M2 P2",
  "Secret Deck M3 P1",
  "Secret Deck M3 P2",
  "Secret Deck M4 P1",
  "Secret Deck M4 P2",
  "Secret Deck M5 P1",
  "Secret Deck M5 P2",
  "Secret Deck M6 P1",
  "Secret Deck M6 P2",
  "Secret Deck M7 P1",
  "Secret Deck M7 P2",
  "Secret Deck M8 P1",
  "Secret Deck M8 P2",
  "Secret Guest Deck M9",
  "Secret Guest Deck M10",
];

interface SeatFixture {
  readonly accountId: string | null;
  readonly legend: string;
  readonly champion: string;
  readonly deckName: string;
}

function seat(
  accountId: string | null,
  legend: string,
  champion: string,
  deckName: string,
): SeatFixture {
  return { accountId, legend, champion, deckName };
}

function deckMeta(seatFixture: SeatFixture): DeckMeta {
  return {
    source: "custom",
    deckId: null,
    name: seatFixture.deckName,
    legend: seatFixture.legend,
    champion: seatFixture.champion,
  };
}

interface MatchFixture {
  readonly matchId: string;
  readonly finishedAt: number;
  readonly mode: "ranked" | "casual";
  readonly p1: SeatFixture;
  readonly p2: SeatFixture;
  readonly winnerSeat: "p1" | "p2";
}

function matchInput(fixture: MatchFixture): MatchHistoryInput {
  const { p1, p2 } = fixture;
  const winner = fixture.winnerSeat === "p1" ? p1.accountId : p2.accountId;
  if (winner === null) throw new Error("winner must have an account");
  return {
    matchId: fixture.matchId,
    roomId: fixture.matchId.replace("4000", "5000"),
    rematchOf: null,
    mode: fixture.mode,
    season: new Date(fixture.finishedAt).toISOString().slice(0, 7),
    startedAt: fixture.finishedAt - 60_000,
    finishedAt: fixture.finishedAt,
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: fixture.winnerSeat,
    p1AccountId: p1.accountId,
    p2AccountId: p2.accountId,
    winnerAccountId: winner,
    p1Deck: deckMeta(p1),
    p2Deck: deckMeta(p2),
  };
}

function details(
  matchId: string,
  overrides: Partial<MatchHistoryDetailsInput> = {},
): MatchHistoryDetailsInput {
  return {
    matchId,
    firstPlayer: "p1",
    turns: 0,
    p1Score: 0,
    p2Score: 0,
    p1Battlefield: null,
    p2Battlefield: null,
    p1OpeningHand: null,
    p2OpeningHand: null,
    p1MulliganReturned: null,
    p2MulliganReturned: null,
    p1HandKept: null,
    p2HandKept: null,
    p1DeckCards: [],
    p2DeckCards: [],
    ...overrides,
  };
}

const TWO_DECK_CARDS = [
  { section: "main" as const, cardName: "Alpha", copies: 2 },
  { section: "main" as const, cardName: "Beta", copies: 1 },
  { section: "main" as const, cardName: "Gamma", copies: 1 },
  { section: "rune" as const, cardName: "Fury Rune", copies: 6 },
  { section: "battlefield" as const, cardName: "Void Gate", copies: 1 },
];
const THREE_DECK_CARDS = [
  { section: "main" as const, cardName: "Delta", copies: 2 },
  { section: "main" as const, cardName: "Alpha", copies: 1 },
  { section: "rune" as const, cardName: "Order Rune", copies: 6 },
  { section: "battlefield" as const, cardName: "Altar to Unity", copies: 1 },
];

function parseQuery(query: string) {
  const parsed = parseGlobalStatsQueryParams(new URLSearchParams(query), NOW);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const SEASON_ALL = "period=season&season=2026-12&mode=all";

async function overview(db: MetaStatsDb, query: string = SEASON_ALL) {
  return getMetaOverview(db, parseQuery(query), NOW);
}

async function legendDetail(db: MetaStatsDb, legend: string, query: string = SEASON_ALL) {
  return getMetaLegendDetail(db, parseQuery(query), legend, NOW);
}

describe("meta stats repository (#1289)", () => {
  let testDb: TestDatabase;
  let sql: postgres.Sql;
  let db: NodePgDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase("rb_meta_stats_test", { url });
    sql = testDb.sql;
    db = testDb.db;

    for (let index = 0; index < ACCOUNTS.length; index += 1) {
      const account = ACCOUNTS[index]!;
      const metadata = { display_name: PLAYER_NAMES[index]! };
      await sql`
        insert into auth.users (id, email, raw_user_meta_data)
        values (${account}, ${PLAYER_EMAILS[index]!}, ${JSON.stringify(metadata)}::jsonb)`;
      await sql`
        insert into profiles (id, display_name)
        values (${account}, ${PLAYER_NAMES[index]!})
        on conflict (id) do update set display_name = excluded.display_name`;
    }

    const fixtures: MatchFixture[] = [
      {
        matchId: M1,
        finishedAt: Date.UTC(2026, 11, 1, 0, 0, 0),
        mode: "ranked",
        p1: seat(A, L1, "Annie - Fiery", "Secret Deck M1 P1"),
        p2: seat(B, L2, "Garen - Commander", "Secret Deck M1 P2"),
        winnerSeat: "p1",
      },
      {
        matchId: M2,
        finishedAt: Date.UTC(2026, 11, 31, 23, 59, 59, 999),
        mode: "casual",
        p1: seat(C, L2, "Garen - Commander", "Secret Deck M2 P1"),
        p2: seat(A, L1, "Annie - Fiery", "Secret Deck M2 P2"),
        winnerSeat: "p2",
      },
      {
        matchId: M3,
        finishedAt: Date.UTC(2026, 11, 15, 12, 0, 0),
        mode: "ranked",
        p1: seat(A, L1, "Annie - Fiery", "Secret Deck M3 P1"),
        p2: seat(B, L1, "Annie - Fiery", "Secret Deck M3 P2"),
        winnerSeat: "p1",
      },
      {
        matchId: M4,
        finishedAt: Date.UTC(2026, 11, 10, 12, 0, 0),
        mode: "casual",
        p1: seat(D, L1, "Annie - Fiery", "Secret Deck M4 P1"),
        p2: seat(E, L3, "Lux - Lady of Luminosity", "Secret Deck M4 P2"),
        winnerSeat: "p2",
      },
      {
        matchId: M5,
        finishedAt: Date.UTC(2026, 11, 12, 12, 0, 0),
        mode: "casual",
        p1: seat(F, L3, "Lux - Lady of Luminosity", "Secret Deck M5 P1"),
        p2: seat(G, L2, "Garen - Commander", "Secret Deck M5 P2"),
        winnerSeat: "p1",
      },
      {
        matchId: M6,
        finishedAt: Date.UTC(2026, 11, 18, 12, 0, 0),
        mode: "ranked",
        p1: seat(C, L1, "Annie - Fiery", "Secret Deck M6 P1"),
        p2: seat(G, L2, "Garen - Commander", "Secret Deck M6 P2"),
        winnerSeat: "p2",
      },
      {
        matchId: M7,
        finishedAt: Date.UTC(2027, 0, 1, 0, 0, 0),
        mode: "ranked",
        p1: seat(A, L1, "Annie - Fiery", "Secret Deck M7 P1"),
        p2: seat(F, L2, "Garen - Commander", "Secret Deck M7 P2"),
        winnerSeat: "p1",
      },
      {
        matchId: M8,
        finishedAt: Date.UTC(2026, 10, 30, 23, 59, 59, 999),
        mode: "casual",
        p1: seat(B, L1, "Annie - Fiery", "Secret Deck M8 P1"),
        p2: seat(C, L2, "Garen - Commander", "Secret Deck M8 P2"),
        winnerSeat: "p2",
      },
      {
        matchId: M9,
        finishedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
        mode: "ranked",
        p1: seat(null, L1, "Annie - Fiery", "Secret Guest Deck M9"),
        p2: seat(E, L2, "Garen - Commander", "Secret Guest Deck M9"),
        winnerSeat: "p2",
      },
      {
        matchId: M10,
        finishedAt: Date.UTC(2026, 11, 21, 12, 0, 0),
        mode: "casual",
        p1: seat(A, L1, "Annie - Fiery", "Secret Guest Deck M10"),
        p2: seat(null, L2, "Garen - Commander", "Secret Guest Deck M10"),
        winnerSeat: "p1",
      },
    ];

    for (const fixture of fixtures) {
      await recordMatchHistory(db, matchInput(fixture));
    }

    await recordMatchHistoryDetails(
      db,
      details(M1, {
        firstPlayer: "p1",
        turns: 4,
        p1Score: 2,
        p2Score: 1,
        p1DeckCards: TWO_DECK_CARDS,
        p2DeckCards: THREE_DECK_CARDS,
        p1OpeningHand: ["Alpha", "Alpha", "Gamma"],
        p1MulliganReturned: ["Gamma"],
        p1HandKept: ["Alpha", "Beta", "Beta"],
        p2OpeningHand: ["Delta", "Delta", "Epsilon"],
        p2MulliganReturned: [],
        p2HandKept: ["Delta", "Alpha", "Epsilon"],
      }),
    );
    await recordMatchHistoryDetails(
      db,
      details(M2, {
        firstPlayer: "p2",
        turns: 8,
        p1DeckCards: THREE_DECK_CARDS,
        p2DeckCards: [
          { section: "main", cardName: "Alpha", copies: 4 },
          { section: "main", cardName: "Eta", copies: 2 },
          { section: "rune", cardName: "Fury Rune", copies: 6 },
          { section: "battlefield", cardName: "Void Gate", copies: 1 },
        ],
        p1OpeningHand: ["Alpha", "Delta", "Zeta", "Zeta"],
        p1MulliganReturned: ["Zeta", "Zeta"],
        p1HandKept: ["Alpha", "Delta", "Eta", "Theta"],
        p2OpeningHand: ["Eta", "Alpha"],
        p2MulliganReturned: [],
        p2HandKept: ["Eta", "Alpha", "Alpha"],
      }),
    );
    await recordMatchHistoryDetails(
      db,
      details(M3, {
        firstPlayer: "p2",
        turns: 10,
        p1DeckCards: [
          { section: "main", cardName: "Alpha", copies: 3 },
          { section: "rune", cardName: "Fury Rune", copies: 6 },
          { section: "battlefield", cardName: "Grove of the God-Willow", copies: 1 },
        ],
        p2DeckCards: TWO_DECK_CARDS,
        p1OpeningHand: ["Alpha", "Beta", "Alpha"],
        p1MulliganReturned: ["Beta"],
        p1HandKept: ["Alpha", "Alpha"],
        p2OpeningHand: ["Alpha", "Beta", "Gamma"],
        p2MulliganReturned: ["Gamma"],
        p2HandKept: ["Alpha", "Beta"],
      }),
    );
    // M4 is an old match: base row only, no order, turns, lists or hands.
    await recordMatchHistoryDetails(
      db,
      details(M5, {
        firstPlayer: "p1",
        turns: 0,
        p1DeckCards: [
          { section: "main", cardName: "Alpha", copies: 1 },
          { section: "main", cardName: "Zeta", copies: 2 },
          { section: "rune", cardName: "Fury Rune", copies: 6 },
          { section: "battlefield", cardName: "Windswept Hillock", copies: 1 },
        ],
        p2DeckCards: THREE_DECK_CARDS,
      }),
    );
    await sql`
      update match_history set first_player = null, turns = null where match_id = ${M5}`;
    await recordMatchHistoryDetails(
      db,
      details(M6, {
        firstPlayer: "p1",
        turns: 2,
        p1OpeningHand: ["HandOnly", "HandOnly", "HandOnly"],
        p1MulliganReturned: [],
        p1HandKept: ["HandOnly"],
        p2OpeningHand: ["HandOnly", "Other"],
        p2MulliganReturned: ["Other"],
        p2HandKept: ["HandOnly", "Other"],
      }),
    );
    // M7/M8 are outside the season; M9/M10 are guest/practice matches.
    await recordMatchHistoryDetails(
      db,
      details(M9, {
        firstPlayer: "p1",
        turns: 3,
        p1DeckCards: [
          { section: "main", cardName: "SecretCard", copies: 1 },
          { section: "rune", cardName: "Fury Rune", copies: 6 },
        ],
        p2DeckCards: THREE_DECK_CARDS,
        p1OpeningHand: ["SecretCard"],
        p1MulliganReturned: [],
        p1HandKept: ["SecretCard"],
        p2OpeningHand: ["Other"],
        p2MulliganReturned: [],
        p2HandKept: ["Other"],
      }),
    );
  }, 60_000);

  afterAll(async () => {
    await testDb?.drop();
  });

  it("aggregates every overview number for the season, including mirrors and old matches", async () => {
    const value = await overview(db);
    expect(metaOverviewSchema.parse(value)).toEqual(value);
    expect(value).toEqual({
      period: "season",
      season: "2026-12",
      mode: "all",
      periodLabel: "December 2026 (UTC)",
      updatedAt: UPDATED_AT,
      matches: 6,
      players: 7,
      legends: [
        {
          legend: L1,
          games: 4,
          wins: 2,
          mirrors: 1,
          players: 4,
          first: { games: 3, wins: 2 },
          second: { games: 0, wins: 0 },
          medianTurns: 4,
        },
        {
          legend: L2,
          games: 4,
          wins: 1,
          mirrors: 0,
          players: 3,
          first: { games: 0, wins: 0 },
          second: { games: 3, wins: 1 },
          medianTurns: 4,
        },
        {
          legend: L3,
          games: 2,
          wins: 2,
          mirrors: 0,
          players: 2,
          first: { games: 0, wins: 0 },
          second: { games: 0, wins: 0 },
          medianTurns: null,
        },
      ],
      cells: [
        {
          legend: L1,
          opponent: L2,
          games: 3,
          wins: 2,
          first: { games: 3, wins: 2 },
          second: { games: 0, wins: 0 },
          medianTurns: 4,
        },
        {
          legend: L2,
          opponent: L1,
          games: 3,
          wins: 1,
          first: { games: 0, wins: 0 },
          second: { games: 3, wins: 1 },
          medianTurns: 4,
        },
        {
          legend: L1,
          opponent: L3,
          games: 1,
          wins: 0,
          first: { games: 0, wins: 0 },
          second: { games: 0, wins: 0 },
          medianTurns: null,
        },
        {
          legend: L2,
          opponent: L3,
          games: 1,
          wins: 0,
          first: { games: 0, wins: 0 },
          second: { games: 0, wins: 0 },
          medianTurns: null,
        },
        {
          legend: L3,
          opponent: L1,
          games: 1,
          wins: 1,
          first: { games: 0, wins: 0 },
          second: { games: 0, wins: 0 },
          medianTurns: null,
        },
        {
          legend: L3,
          opponent: L2,
          games: 1,
          wins: 1,
          first: { games: 0, wins: 0 },
          second: { games: 0, wins: 0 },
          medianTurns: null,
        },
      ],
      mirrors: [
        {
          legend: L1,
          matches: 1,
          first: { games: 1, wins: 0 },
          medianTurns: 10,
        },
      ],
    });
  });

  it("respects UTC period boundaries and sums ranked + casual into all", async () => {
    const season = await overview(db);
    const all = await overview(db, "period=all");
    const week = await overview(db, "period=7d");
    const month = await overview(db, "period=30d");
    const ranked = await overview(db, "period=season&season=2026-12&mode=ranked");
    const casual = await overview(db, "period=season&season=2026-12&mode=casual");

    expect(season.matches).toBe(6);
    expect(all.matches).toBe(8);
    expect(all.legends.map((row) => row.legend)).toEqual(season.legends.map((row) => row.legend));
    const allL1L2 = all.cells.find((cell) => cell.legend === L1 && cell.opponent === L2);
    expect(allL1L2).toMatchObject({ games: 5, wins: 3, medianTurns: 4 });

    expect(week.periodLabel).toBe("Last 7 days (UTC)");
    expect(week.matches).toBe(2);
    expect(week.legends.find((row) => row.legend === L1)).toMatchObject({ games: 2, wins: 2 });
    expect(month.periodLabel).toBe("Last 30 days (UTC)");
    expect(month.matches).toBe(6);
    expect(month.legends.find((row) => row.legend === L3)).toMatchObject({ games: 2 });

    expect(ranked.matches).toBe(3);
    expect(casual.matches).toBe(3);
    expect(ranked.matches + casual.matches).toBe(season.matches);
    const legendTotals = (payload: typeof season, legend: string) => {
      const row = payload.legends.find((candidate) => candidate.legend === legend);
      return { games: row?.games ?? 0, wins: row?.wins ?? 0 };
    };
    for (const legend of [L1, L2, L3]) {
      const rankedRow = legendTotals(ranked, legend);
      const casualRow = legendTotals(casual, legend);
      const allRow = legendTotals(season, legend);
      expect(rankedRow.games + casualRow.games).toBe(allRow.games);
      expect(rankedRow.wins + casualRow.wins).toBe(allRow.wins);
    }
    expect(ranked.legends.some((row) => row.legend === L3)).toBe(false);
    expect(ranked.mirrors).toEqual([
      { legend: L1, matches: 1, first: { games: 1, wins: 0 }, medianTurns: 10 },
    ]);
    expect(casual.mirrors).toEqual([]);
  });

  it("aggregates legend detail lists, cards, battlefields, hands and popular decks", async () => {
    const l1 = await legendDetail(db, L1);
    expect(metaLegendDetailSchema.parse(l1)).toEqual(l1);
    expect(l1).toEqual({
      period: "season",
      season: "2026-12",
      mode: "all",
      periodLabel: "December 2026 (UTC)",
      updatedAt: UPDATED_AT,
      legend: L1,
      lists: 4,
      cards: [
        { card: "Alpha", lists: 4, copies: [0, 2, 2], totalCopies: 11 },
        { card: "Beta", lists: 2, copies: [2, 0, 0], totalCopies: 2 },
        { card: "Gamma", lists: 2, copies: [2, 0, 0], totalCopies: 2 },
        { card: "Eta", lists: 1, copies: [0, 1, 0], totalCopies: 2 },
      ],
      battlefields: [
        { card: "Void Gate", lists: 3 },
        { card: "Grove of the God-Willow", lists: 1 },
      ],
      hands: {
        tracked: 5,
        keptAll: 2,
        cards: [
          { card: "Alpha", opening: 4, returned: 0, kept: 4 },
          { card: "Beta", opening: 2, returned: 1, kept: 2 },
          { card: "Gamma", opening: 2, returned: 2, kept: 0 },
          { card: "Eta", opening: 1, returned: 0, kept: 1 },
          { card: "HandOnly", opening: 1, returned: 0, kept: 1 },
        ],
      },
      popularDecks: [],
    });

    const l2 = await legendDetail(db, L2);
    expect(metaLegendDetailSchema.parse(l2)).toEqual(l2);
    expect(l2.lists).toBe(3);
    expect(l2.cards).toEqual([
      { card: "Delta", lists: 3, copies: [0, 3, 0], totalCopies: 6 },
      { card: "Alpha", lists: 3, copies: [3, 0, 0], totalCopies: 3 },
    ]);
    expect(l2.battlefields).toEqual([{ card: "Altar to Unity", lists: 3 }]);
    expect(l2.hands.tracked).toBe(3);
    expect(l2.hands.keptAll).toBe(1);
    expect(l2.hands.cards).toEqual([
      { card: "Delta", opening: 2, returned: 0, kept: 2 },
      { card: "Alpha", opening: 1, returned: 0, kept: 2 },
      { card: "Other", opening: 1, returned: 1, kept: 1 },
      { card: "Epsilon", opening: 1, returned: 0, kept: 1 },
      { card: "HandOnly", opening: 1, returned: 0, kept: 1 },
      { card: "Zeta", opening: 1, returned: 1, kept: 0 },
      { card: "Eta", opening: 0, returned: 0, kept: 1 },
      { card: "Theta", opening: 0, returned: 0, kept: 1 },
    ]);
    expect(l2.popularDecks).toEqual([
      {
        champion: "Garen - Commander",
        players: 3,
        games: 3,
        wins: 0,
        main: [
          { card: "Alpha", copies: 1 },
          { card: "Delta", copies: 2 },
        ],
        runes: [{ card: "Order Rune", copies: 6 }],
        battlefields: [{ card: "Altar to Unity", copies: 1 }],
      },
    ]);

    const l3 = await legendDetail(db, L3);
    expect(l3).toMatchObject({
      legend: L3,
      lists: 1,
      cards: [
        { card: "Zeta", lists: 1, copies: [0, 1, 0], totalCopies: 2 },
        { card: "Alpha", lists: 1, copies: [1, 0, 0], totalCopies: 1 },
      ],
      battlefields: [{ card: "Windswept Hillock", lists: 1 }],
      hands: { tracked: 0, keptAll: 0, cards: [] },
      popularDecks: [],
    });

    const untracked = await legendDetail(db, "Darius - Hand of Noxus");
    expect(untracked).toMatchObject({
      lists: 0,
      cards: [],
      battlefields: [],
      hands: { tracked: 0, keptAll: 0, cards: [] },
      popularDecks: [],
    });

    const l2Ranked = await legendDetail(db, L2, "period=season&season=2026-12&mode=ranked");
    const l2Casual = await legendDetail(db, L2, "period=season&season=2026-12&mode=casual");
    expect(l2Ranked.lists).toBe(1);
    expect(l2Casual.lists).toBe(2);
    expect(l2Ranked.popularDecks).toEqual([]);
    expect(l2Casual.popularDecks).toEqual([]);
    expect(l2.lists).toBe(l2Ranked.lists + l2Casual.lists);
  });

  it("never exposes account ids, UUIDs, emails, player names, deck names or extra keys", async () => {
    const overviews = [await overview(db), await overview(db, "period=all")];
    const details = [
      await legendDetail(db, L1),
      await legendDetail(db, L2),
      await legendDetail(db, L3),
    ];
    const text = JSON.stringify([...overviews, ...details]);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    for (const value of [...ACCOUNTS, ...PLAYER_NAMES, ...PLAYER_EMAILS, ...DECK_NAMES]) {
      expect(text).not.toContain(value);
    }
    expect(text).not.toContain("SecretCard");
    expect(text).not.toContain("Secret Guest");
    const overviewKeys = [
      "cells",
      "legends",
      "matches",
      "mirrors",
      "mode",
      "period",
      "periodLabel",
      "players",
      "season",
      "updatedAt",
    ];
    expect(Object.keys(overviews[0]!).sort()).toEqual(overviewKeys);
    expect(Object.keys(details[0]!).sort()).toEqual(
      [
        "battlefields",
        "cards",
        "hands",
        "legend",
        "lists",
        "mode",
        "period",
        "periodLabel",
        "popularDecks",
        "season",
        "updatedAt",
      ].sort(),
    );
    expect(Object.keys(details[1]!.popularDecks[0]!).sort()).toEqual(
      ["battlefields", "champion", "games", "main", "players", "runes", "wins"].sort(),
    );
  });
});

describe("meta stats invariants and performance over a 20k seed (#1289)", () => {
  let testDb: TestDatabase;
  let db: NodePgDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase("rb_meta_stats_large", { url });
    db = testDb.db;
    await seedLargeMetaDataset(testDb.sql, { matches: 20_000, seed: 1289 });
  }, 120_000);

  afterAll(async () => {
    await testDb?.drop();
  });

  it("keeps cell inverses and legend totals consistent over the large seed", async () => {
    const value = await overview(db, "period=all");
    expect(metaOverviewSchema.parse(value)).toEqual(value);
    expect(value.matches).toBe(20_000);
    expect(value.players).toBe(60);
    expect(value.legends.length).toBeGreaterThan(0);
    expect(value.cells.length).toBeGreaterThan(0);
    expect(value.mirrors.length).toBeGreaterThan(0);

    const cellMap = new Map(
      value.cells.map((cell) => [`${cell.legend}\u0000${cell.opponent}`, cell]),
    );
    for (const cell of value.cells) {
      expect(cell.legend).not.toBe(cell.opponent);
      expect(cell.wins).toBeLessThanOrEqual(cell.games);
      expect(cell.first.games + cell.second.games).toBeLessThanOrEqual(cell.games);
      expect(cell.first.wins).toBeLessThanOrEqual(cell.first.games);
      expect(cell.second.wins).toBeLessThanOrEqual(cell.second.games);
      const inverse = cellMap.get(`${cell.opponent}\u0000${cell.legend}`);
      expect(inverse).toBeDefined();
      if (inverse === undefined) continue;
      expect(inverse.games).toBe(cell.games);
      expect(inverse.wins).toBe(cell.games - cell.wins);
      expect(inverse.medianTurns).toBe(cell.medianTurns);
      expect(cell.first.games).toBe(inverse.second.games);
      expect(cell.second.games).toBe(inverse.first.games);
      expect(cell.first.wins + inverse.second.wins).toBe(cell.first.games);
      expect(cell.second.wins + inverse.first.wins).toBe(cell.second.games);
    }

    let legendGames = 0;
    let legendWins = 0;
    let mirrorMatches = 0;
    for (const legend of value.legends) {
      const cells = value.cells.filter((cell) => cell.legend === legend.legend);
      expect(cells.reduce((total, cell) => total + cell.games, 0)).toBe(legend.games);
      expect(cells.reduce((total, cell) => total + cell.wins, 0)).toBe(legend.wins);
      const mirror = value.mirrors.find((row) => row.legend === legend.legend);
      expect(mirror?.matches ?? 0).toBe(legend.mirrors);
      expect(legend.first.games + legend.second.games).toBeLessThanOrEqual(legend.games);
      expect(legend.first.wins).toBeLessThanOrEqual(legend.first.games);
      expect(legend.second.wins).toBeLessThanOrEqual(legend.second.games);
      expect(legend.wins).toBeLessThanOrEqual(legend.games);
      if (legend.medianTurns !== null) expect(legend.medianTurns).toBeGreaterThanOrEqual(0);
      legendGames += legend.games;
      legendWins += legend.wins;
      mirrorMatches += legend.mirrors;
    }
    expect(legendGames).toBe(2 * (value.matches - mirrorMatches));
    expect(legendWins).toBe(value.matches - mirrorMatches);

    for (const mirror of value.mirrors) {
      expect(mirror.matches).toBeGreaterThan(0);
      expect(mirror.first.games).toBeLessThanOrEqual(mirror.matches);
      expect(mirror.first.wins).toBeLessThanOrEqual(mirror.first.games);
    }

    const topLegend = value.legends[0]!.legend;
    const detail = await legendDetail(db, topLegend, "period=all");
    expect(metaLegendDetailSchema.parse(detail)).toEqual(detail);
    expect(detail.popularDecks.length).toBe(3);
    for (const deck of detail.popularDecks) {
      expect(deck.players).toBeGreaterThanOrEqual(3);
      expect(deck.wins).toBeLessThanOrEqual(deck.games);
      expect(deck.main.length).toBeGreaterThan(0);
      expect(deck.runes.length).toBeGreaterThan(0);
      expect(deck.battlefields.length).toBeGreaterThan(0);
    }
    for (let index = 1; index < detail.popularDecks.length; index += 1) {
      expect(detail.popularDecks[index - 1]!.games).toBeGreaterThanOrEqual(
        detail.popularDecks[index]!.games,
      );
    }
    expect(JSON.stringify([value, detail])).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  }, 60_000);

  it("answers both queries in under 1s with 20k matches", async () => {
    const query = parseQuery("period=season&season=2026-12&mode=all");
    const first = await getMetaOverview(db, query, NOW);
    const legend = first.legends[0]!.legend;

    const measure = async (run: () => Promise<unknown>): Promise<number[]> => {
      const times: number[] = [];
      for (let index = 0; index < 3; index += 1) {
        const started = performance.now();
        await run();
        times.push(performance.now() - started);
      }
      return times;
    };

    const overviewTimes = await measure(() => getMetaOverview(db, query, NOW));
    const detailTimes = await measure(() => getMetaLegendDetail(db, query, legend, NOW));
    expect(Math.max(...overviewTimes)).toBeLessThan(1_000);
    expect(Math.max(...detailTimes)).toBeLessThan(1_000);
  }, 60_000);
});
