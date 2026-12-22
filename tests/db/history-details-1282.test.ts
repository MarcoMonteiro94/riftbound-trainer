import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getMatchHistory,
  getMatchHistoryDetails,
  recordMatchHistory,
  recordMatchHistoryDetails,
} from "@/lib/db/history";
import type { MatchHistoryDetailsInput, MatchHistoryInput } from "@/lib/sim/online";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_history_details_test", { url });
  sql = testDb.sql;
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.drop();
});

async function asRole<T>(
  role: "authenticated" | "anon" | "service_role",
  userId: string | null,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (userId !== null) {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
    }
    return fn(tx);
  }) as Promise<T>;
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DEC_15 = Date.UTC(2026, 11, 15, 12, 0, 0);

function historyInput(overrides: Partial<MatchHistoryInput> = {}): MatchHistoryInput {
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    startedAt: DEC_15,
    finishedAt: DEC_15 + 60_000,
    durationMs: 60_000,
    endReason: "concede",
    winnerSeat: "p2",
    p1AccountId: A,
    p2AccountId: B,
    winnerAccountId: B,
    p1Deck: {
      source: "starter",
      deckId: null,
      name: "Annie - Dark Child",
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
    },
    p2Deck: {
      source: "custom",
      deckId: null,
      name: "Bob custom",
      legend: "Garen - Might of Demacia",
      champion: "Garen - Commander",
    },
    createdAt: DEC_15 + 60_000,
    ...overrides,
  };
}

function detailsInput(
  matchId: string,
  overrides: Partial<MatchHistoryDetailsInput> = {},
): MatchHistoryDetailsInput {
  return {
    matchId,
    firstPlayer: "p2",
    turns: 3,
    p1Score: 2,
    p2Score: 5,
    p1Battlefield: "Void Gate",
    p2Battlefield: "Trifarian War Camp",
    p1OpeningHand: ["Pouty Poro", "Annie - Stubborn", "Gust", "Flash"],
    p2OpeningHand: ["Daring Poro", "Garen - Rugged", "Confront", "Back to Back"],
    p1MulliganReturned: ["Gust", "Flash"],
    p2MulliganReturned: [],
    p1HandKept: ["Pouty Poro", "Annie - Stubborn", "Incinerate", "Tibbers"],
    p2HandKept: ["Daring Poro", "Garen - Rugged", "Confront", "Back to Back"],
    p1DeckCards: [
      { section: "main", cardName: "Annie - Fiery", copies: 1 },
      { section: "main", cardName: "Pouty Poro", copies: 3 },
      { section: "rune", cardName: "Chaos Rune", copies: 6 },
      { section: "rune", cardName: "Fury Rune", copies: 6 },
      { section: "battlefield", cardName: "Grove of the God-Willow", copies: 1 },
      { section: "battlefield", cardName: "Void Gate", copies: 1 },
      { section: "battlefield", cardName: "Windswept Hillock", copies: 1 },
    ],
    p2DeckCards: [
      { section: "main", cardName: "Garen - Commander", copies: 1 },
      { section: "main", cardName: "Garen - Rugged", copies: 2 },
      { section: "rune", cardName: "Body Rune", copies: 6 },
      { section: "rune", cardName: "Order Rune", copies: 6 },
      { section: "battlefield", cardName: "The Arena's Greatest", copies: 1 },
      { section: "battlefield", cardName: "The Dreaming Tree", copies: 1 },
      { section: "battlefield", cardName: "Trifarian War Camp", copies: 1 },
    ],
    ...overrides,
  };
}

describe("migration 0014: match history details (#1282)", () => {
  it("adds nullable detail columns to match_history and a RLS-protected deck cards table", async () => {
    const columns = await sql<{ column_name: string; is_nullable: string }[]>`
      select column_name, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'match_history'
        and column_name in (
          'first_player', 'turns', 'p1_score', 'p2_score', 'p1_battlefield', 'p2_battlefield',
          'p1_opening_hand', 'p2_opening_hand', 'p1_mulligan_returned', 'p2_mulligan_returned',
          'p1_hand_kept', 'p2_hand_kept', 'details_recorded_at'
        )
      order by column_name`;
    expect(columns).toHaveLength(13);
    expect(columns.every((column) => column.is_nullable === "YES")).toBe(true);

    const rls = await sql<{ relrowsecurity: boolean }[]>`
      select c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'match_history_deck_cards'`;
    expect(rls).toEqual([{ relrowsecurity: true }]);
    const policies = await sql`
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'match_history_deck_cards'`;
    expect(policies).toEqual([]);

    await expect(
      asRole("anon", null, (tx) => tx`select count(*) from match_history_deck_cards`),
    ).rejects.toThrow();
    await expect(
      asRole("authenticated", A, (tx) => tx`select count(*) from match_history_deck_cards`),
    ).rejects.toThrow();
    await expect(
      asRole(
        "authenticated",
        A,
        (tx) => tx`insert into match_history_deck_cards (match_id, seat, section, card_name, copies)
                   values (${randomUUID()}, 'p1', 'main', 'Pouty Poro', 1)`,
      ),
    ).rejects.toThrow();
    await expect(
      asRole(
        "service_role",
        null,
        (tx) => tx`select count(*)::int as count from match_history_deck_cards`,
      ),
    ).resolves.toEqual([{ count: expect.any(Number) }]);
    await expect(
      asRole("service_role", null, (tx) => tx`select count(*)::int as count from match_history`),
    ).resolves.toEqual([{ count: expect.any(Number) }]);
  });

  it("applies on top of an existing match_history row without rewriting it", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "rb-migrations-1282-"));
    const journalPath = path.join(folder, "meta", "_journal.json");
    let legacy: TestDatabase | null = null;
    try {
      cpSync(MIGRATIONS, folder, { recursive: true });
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: { idx: number; tag: string }[];
      };
      journal.entries = journal.entries.filter((entry) => entry.tag !== "0014_history_details");
      writeFileSync(journalPath, JSON.stringify(journal));
      rmSync(path.join(folder, "0014_history_details.sql"));
      legacy = await createTestDatabase("rb_history_details_migration", {
        url,
        migrationsFolder: folder,
      });
      const matchId = randomUUID();
      await legacy.sql`
        insert into match_history (
          match_id, room_id, mode, season, started_at, finished_at, duration_ms,
          end_reason, winner_seat, p1_account_id, p2_account_id, winner_account_id,
          p1_deck_source, p1_deck_name, p1_legend, p1_champion,
          p2_deck_source, p2_deck_name, p2_legend, p2_champion, created_at
        ) values (
          ${matchId}, ${randomUUID()}, 'casual', '2026-12',
          ${new Date(DEC_15).toISOString()}::timestamptz,
          ${new Date(DEC_15 + 1_000).toISOString()}::timestamptz,
          1000, 'concede', 'p2', ${A}, ${B}, ${B},
          'starter', 'Annie', 'Annie', 'Annie',
          'custom', 'Bob', 'Garen', 'Garen',
          ${new Date(DEC_15 + 1_000).toISOString()}::timestamptz
        )`;
      const migration = readFileSync(path.join(MIGRATIONS, "0014_history_details.sql"), "utf8");
      const statements = migration
        .split("--> statement-breakpoint")
        .map((part) => part.trim())
        .filter((part) => part !== "");
      for (const statement of statements) await legacy.sql.unsafe(statement);
      const [row] = await legacy.sql`
        select match_id, end_reason, winner_seat, first_player, turns, p1_score, p2_score,
               p1_opening_hand, details_recorded_at
        from match_history where match_id = ${matchId}`;
      expect(row).toEqual({
        match_id: matchId,
        end_reason: "concede",
        winner_seat: "p2",
        first_player: null,
        turns: null,
        p1_score: null,
        p2_score: null,
        p1_opening_hand: null,
        details_recorded_at: null,
      });
    } finally {
      await legacy?.drop();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("keeps old matches without details as nulls and returns no details", async () => {
    const matchId = randomUUID();
    await recordMatchHistory(db, historyInput({ matchId }));
    const [row] = await sql`
      select first_player, turns, p1_score, p2_score, p1_battlefield, p2_battlefield,
             p1_opening_hand, p2_opening_hand, p1_mulligan_returned, p2_mulligan_returned,
             p1_hand_kept, p2_hand_kept, details_recorded_at
      from match_history where match_id = ${matchId}`;
    expect(row).toEqual({
      first_player: null,
      turns: null,
      p1_score: null,
      p2_score: null,
      p1_battlefield: null,
      p2_battlefield: null,
      p1_opening_hand: null,
      p2_opening_hand: null,
      p1_mulligan_returned: null,
      p2_mulligan_returned: null,
      p1_hand_kept: null,
      p2_hand_kept: null,
      details_recorded_at: null,
    });
    expect(await getMatchHistoryDetails(db, matchId)).toBeNull();
    expect(await getMatchHistory(db, matchId)).not.toBeNull();
    const cards = await sql`select * from match_history_deck_cards where match_id = ${matchId}`;
    expect(cards).toEqual([]);
  });

  it("records details idempotently (including concurrent duplicates) and keeps cards queryable", async () => {
    const matchId = randomUUID();
    await recordMatchHistory(db, historyInput({ matchId }));
    const input = detailsInput(matchId);
    const first = await recordMatchHistoryDetails(db, input);
    const duplicate = await recordMatchHistoryDetails(db, {
      ...input,
      firstPlayer: "p1",
      turns: 99,
      p1Score: 8,
      p2Score: 0,
      p1DeckCards: [{ section: "main", cardName: "Annie - Fiery", copies: 3 }],
    });
    expect(duplicate).toEqual(first);
    expect(await getMatchHistoryDetails(db, matchId)).toEqual(first);
    expect(first).toMatchObject({
      matchId,
      firstPlayer: "p2",
      turns: 3,
      p1Score: 2,
      p2Score: 5,
      p1Battlefield: "Void Gate",
      p2Battlefield: "Trifarian War Camp",
      p1OpeningHand: input.p1OpeningHand,
      p2OpeningHand: input.p2OpeningHand,
      p1MulliganReturned: ["Gust", "Flash"],
      p2MulliganReturned: [],
      p1HandKept: input.p1HandKept,
      p2HandKept: input.p2HandKept,
      p1DeckCards: input.p1DeckCards,
      p2DeckCards: input.p2DeckCards,
    });

    const cardCounts = await sql`
      select seat, sum(copies)::int as copies
      from match_history_deck_cards
      where match_id = ${matchId} and card_name = 'Fury Rune' and section = 'rune'
      group by seat`;
    expect(cardCounts).toEqual([{ seat: "p1", copies: 6 }]);
    const total = await sql`
      select count(*)::int as count from match_history_deck_cards where match_id = ${matchId}`;
    expect(total).toEqual([{ count: input.p1DeckCards.length + input.p2DeckCards.length }]);

    // Concurrent duplicate writes with a second pool converge to one stored set.
    const secondId = randomUUID();
    await recordMatchHistory(db, historyInput({ matchId: secondId }));
    const secondInput = detailsInput(secondId, { firstPlayer: "p1" });
    const secondPool = testDb.createPool();
    const secondDb = drizzle(secondPool);
    try {
      const [left, right] = await Promise.all([
        recordMatchHistoryDetails(db, secondInput),
        recordMatchHistoryDetails(secondDb, secondInput),
      ]);
      expect(left).toEqual(right);
      const rows = await sql`
        select count(*)::int as count from match_history_deck_cards where match_id = ${secondId}`;
      expect(rows).toEqual([
        { count: secondInput.p1DeckCards.length + secondInput.p2DeckCards.length },
      ]);
    } finally {
      await secondPool.end();
    }

    // Details need the base row; deleting the match cascades the deck cards.
    await expect(recordMatchHistoryDetails(db, detailsInput(randomUUID()))).rejects.toThrow(
      /not found/,
    );
    await sql`delete from match_history where match_id = ${matchId}`;
    const afterDelete = await sql`
      select count(*)::int as count from match_history_deck_cards where match_id = ${matchId}`;
    expect(afterDelete).toEqual([{ count: 0 }]);
  });
});
