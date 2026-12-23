import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getUserMatchDetail, listUserMatches } from "@/lib/db/user-stats";
import { matchHistory } from "@/lib/db/schema";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const A = "a1425000-0000-4000-8000-000000000001";
const B = "b1425000-0000-4000-8000-000000000002";
const C = "c1425000-0000-4000-8000-000000000003";
const M_REPLAY = "14250000-0000-4000-8000-000000000001";
const M_NONE = "14250000-0000-4000-8000-000000000002";
const M_OLD_FORMAT = "14250000-0000-4000-8000-000000000003";
const M_FOREIGN = "14250000-0000-4000-8000-000000000004";
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const ALL_RANGE = { period: "all", season: null, startMs: null, endMs: null } as const;

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

type MatchInsert = typeof matchHistory.$inferInsert;

function row(
  matchId: string,
  finishedAt: number,
  owner: { readonly p1AccountId: string; readonly p2AccountId: string },
): MatchInsert {
  return {
    matchId,
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    startedAt: new Date(finishedAt - 60_000),
    finishedAt: new Date(finishedAt),
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: owner.p1AccountId,
    p2AccountId: owner.p2AccountId,
    winnerAccountId: owner.p1AccountId,
    p1DeckSource: "starter",
    p1DeckId: null,
    p1DeckName: "Annie Starter",
    p1Legend: "Annie",
    p1Champion: "Annie",
    p2DeckSource: "starter",
    p2DeckId: null,
    p2DeckName: "Garen Starter",
    p2Legend: "Garen",
    p2Champion: "Garen",
    createdAt: new Date(finishedAt),
  };
}

async function insertReplay(matchId: string, formatVersion = 1): Promise<void> {
  await sql`
    insert into match_replays (
      match_id, format_version, config, players, deck_lists, intents,
      defs_hash, final_hash, engine_version, checkpoints
    ) values (
      ${matchId}, ${formatVersion}, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb,
      'defs', 'final', 'test', '[]'::jsonb
    )
  `;
}

const list = (accountId: string) =>
  listUserMatches(db, {
    accountId,
    mode: "all",
    range: ALL_RANGE,
    season: null,
    legend: null,
    cursor: null,
    limit: 20,
  });

beforeAll(async () => {
  testDb = await createTestDatabase("rb_user_matches_replay_1425", {
    url: requireDatabaseUrl(),
  });
  sql = testDb.sql;
  db = testDb.db;

  await db
    .insert(matchHistory)
    .values([
      row(M_REPLAY, NOW, { p1AccountId: A, p2AccountId: B }),
      row(M_NONE, NOW - 1_000, { p1AccountId: A, p2AccountId: B }),
      row(M_OLD_FORMAT, NOW - 2_000, { p1AccountId: A, p2AccountId: B }),
      row(M_FOREIGN, NOW - 3_000, { p1AccountId: B, p2AccountId: C }),
    ]);
  await insertReplay(M_REPLAY);
  await insertReplay(M_OLD_FORMAT, 99);
  await insertReplay(M_FOREIGN, 1);
});

afterAll(async () => {
  await testDb?.drop();
});

describe("matches listing/detail hasReplay (#1425)", () => {
  it("flags only the participant's match with a readable replay version", async () => {
    const page = await list(A);
    const byId = new Map(page.items.map((item) => [item.matchId, item]));
    expect([...byId.keys()]).toEqual([M_REPLAY, M_NONE, M_OLD_FORMAT]);
    expect(byId.get(M_REPLAY)?.hasReplay).toBe(true);
    expect(byId.get(M_NONE)?.hasReplay).toBe(false);
    // Formato que o app não lê conta como sem replay.
    expect(byId.get(M_OLD_FORMAT)?.hasReplay).toBe(false);
    expect(byId.has(M_FOREIGN)).toBe(false);

    expect((await getUserMatchDetail(db, { accountId: A, matchId: M_REPLAY }))?.hasReplay).toBe(
      true,
    );
    expect((await getUserMatchDetail(db, { accountId: A, matchId: M_NONE }))?.hasReplay).toBe(
      false,
    );
    expect((await getUserMatchDetail(db, { accountId: A, matchId: M_OLD_FORMAT }))?.hasReplay).toBe(
      false,
    );
    // Partida de outra conta continua invisível (o handler responde o mesmo 404).
    expect(await getUserMatchDetail(db, { accountId: A, matchId: M_FOREIGN })).toBeNull();
    expect((await list(B)).items.find((item) => item.matchId === M_FOREIGN)?.hasReplay).toBe(true);
  });

  it("never leaks the replay rows or any persona marker", async () => {
    const page = await list(A);
    const text = JSON.stringify(page);
    expect(text.match(/intents|checkpoints|deckLists|defsHash|finalHash/)).toBeNull();
    expect(text).not.toMatch(/persona/i);
    const item = (await getUserMatchDetail(db, { accountId: A, matchId: M_REPLAY }))!;
    expect(Object.keys(item).sort()).toEqual(
      [
        "details",
        "durationMs",
        "finishedAt",
        "hasReplay",
        "matchId",
        "mode",
        "opponent",
        "opponentDeck",
        "ratingDelta",
        "ratings",
        "reason",
        "result",
        "score",
        "season",
        "startedAt",
        "turns",
        "yourDeck",
      ].sort(),
    );
  });

  it("answers hasReplay false without the match_replays table", async () => {
    await sql`drop table match_replays`;
    const page = await list(A);
    expect(page.items).toHaveLength(3);
    expect(page.items.every((item) => item.hasReplay === false)).toBe(true);
    const detail = await getUserMatchDetail(db, { accountId: A, matchId: M_REPLAY });
    expect(detail?.hasReplay).toBe(false);
  });
});
