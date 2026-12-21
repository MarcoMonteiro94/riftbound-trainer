import { randomUUID } from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import {
  hashValue,
  type GameConfigInput,
  type GameEndReason,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  MatchSession,
  ReplayDriftError,
  deckMetaFromResolved,
  resolveDeckChoice,
  type NewMatchRecord,
  type RoomRecord,
} from "@/lib/sim/online";
import {
  appendIntent,
  createMatch,
  createRoom,
  deleteExpiredRooms,
  findRoomByCode,
  getMatch,
  setFinalHash,
  updateMatchStatus,
  updateRoom,
} from "@/lib/db/online";
import { onlineMatches, onlineRooms } from "@/lib/db/schema";
import { createDeck } from "@/lib/db/decks";
import { createPostgresSavedDeckLookup, PostgresOnlineStore } from "@/server/online/postgres-store";
import { reconstructDefs } from "@/server/online/rooms";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_online_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

let codeSeq = 0;
function nextCode(): string {
  codeSeq += 1;
  return `ROOM${String(codeSeq).padStart(4, "0")}`;
}

const DECK: DeckList = {
  legend: "Legend",
  champion: "Champion",
  mainDeck: [{ name: "Card A", count: 2 }],
  runes: [{ name: "Rune A", count: 2 }],
  battlefields: ["Bf A"],
};

const DECK_LISTS: Readonly<Record<Seat, DeckList>> = { p1: DECK, p2: DECK };

function newRoomInput(code = nextCode()) {
  return {
    code,
    hostSeat: "p1" as const,
    seats: { p1: { name: "Alice", tokenHash: "hash-1" } },
  };
}

function newMatchInput(id: string, roomId: string): NewMatchRecord {
  return {
    id,
    roomId,
    rematchOf: null,
    config: duelConfig(7) as GameConfigInput,
    deckLists: DECK_LISTS,
    defsHash: "defs-hash",
    createdAt: 1_000,
  };
}

const INTENT: Intent = { type: "mulligan", seat: "p1", cardIds: [] };

function progress(seq: number, overrides: Record<string, unknown> = {}) {
  return {
    seq,
    status: (overrides.status ?? "playing") as "playing" | "finished",
    result: (overrides.result ?? null) as { winner: Seat; reason: GameEndReason } | null,
    finalHash: (overrides.finalHash ?? null) as string | null,
  };
}

async function seedRoom(): Promise<RoomRecord> {
  return createRoom(db, newRoomInput(), { now: 1_000, roomTtlMs: 10_000, id: randomUUID() });
}

describe("online persistence schema and repository", () => {
  it("applies the migrations from scratch with online_rooms and online_matches", async () => {
    const rows = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name in ('online_rooms', 'online_matches')
      order by table_name`;
    expect(rows.map((r) => r.table_name)).toEqual(["online_matches", "online_rooms"]);
  });

  it("enables RLS on online_rooms and online_matches with no policies (#1021)", async () => {
    const rows = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select c.relname, c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('online_rooms', 'online_matches')
      order by c.relname`;
    expect(rows).toEqual([
      { relname: "online_matches", relrowsecurity: true },
      { relname: "online_rooms", relrowsecurity: true },
    ]);
    const policies = await sql`
      select policyname from pg_policies
      where schemaname = 'public' and tablename in ('online_rooms', 'online_matches')`;
    expect(policies).toEqual([]);
  });

  it("round-trips RoomRecord, updates fields and rejects duplicate codes", async () => {
    const code = nextCode();
    const created = await createRoom(db, newRoomInput(code), {
      id: randomUUID(),
      now: 2_000,
      roomTtlMs: 5_000,
    });
    expect(created).toMatchObject({
      code,
      hostSeat: "p1",
      seats: { p1: { name: "Alice", tokenHash: "hash-1" } },
      currentMatchId: null,
      rematchVotes: [],
      createdAt: 2_000,
      updatedAt: 2_000,
      expiresAt: 7_000,
    });
    expect(await findRoomByCode(db, code, 3_000)).toEqual(created);

    await expect(
      createRoom(db, newRoomInput(code), { id: randomUUID(), now: 2_000 }),
    ).rejects.toThrow(/already exists/);

    const nextCodeValue = nextCode();
    const resolvedDeck = await resolveDeckChoice({ kind: "starter", id: "garen" });
    const seatDecks = {
      p1: {
        list: resolvedDeck.list,
        meta: deckMetaFromResolved(resolvedDeck),
        cosmetics: resolvedDeck.cosmetics,
        cardArts: resolvedDeck.cardArts,
      },
    };
    const updated = (await updateRoom(db, {
      ...created,
      code: nextCodeValue,
      seats: {
        ...created.seats,
        p2: { name: "Bob", tokenHash: "hash-2" },
      },
      seatDecks,
      rematchVotes: ["p1"],
      updatedAt: 2_500,
    }))!;
    expect(updated).toMatchObject({
      id: created.id,
      code: nextCodeValue,
      seats: {
        p1: { name: "Alice", tokenHash: "hash-1" },
        p2: { name: "Bob", tokenHash: "hash-2" },
      },
      seatDecks,
      rematchVotes: ["p1"],
      updatedAt: 2_500,
    });
    expect(await findRoomByCode(db, code, 3_000)).toBeNull();
    expect(await findRoomByCode(db, nextCodeValue, 3_000)).toEqual(updated);
    await expect(updateRoom(db, { ...updated, id: randomUUID() })).resolves.toBeNull();
  });

  it("round-trips MatchRecord including an unsigned 32-bit seed and concurrent seq guard", async () => {
    const room = await seedRoom();
    const id = randomUUID();
    const config: GameConfigInput = {
      ...(duelConfig(0) as GameConfigInput),
      seed: 0xffffffff,
    };
    const created = await createMatch(
      db,
      { ...newMatchInput(id, room.id), config },
      { now: 2_000 },
    );
    expect(created).toMatchObject({
      id,
      roomId: room.id,
      seq: 0,
      intents: [],
      status: "playing",
      result: null,
      finalHash: null,
      updatedAt: 2_000,
    });
    expect(created.config.seed).toBe(0xffffffff);
    expect(created.deckLists).toEqual(DECK_LISTS);
    expect(await getMatch(db, id)).toEqual(created);
    expect(await getMatch(db, randomUUID())).toBeNull();
    await expect(createMatch(db, newMatchInput(id, room.id))).rejects.toThrow(/already exists/);

    // Wrong expectedSeq leaves the log untouched.
    expect(await appendIntent(db, id, 1, INTENT, progress(1), 3_000)).toBe(false);
    expect(await getMatch(db, id)).toEqual(created);

    expect(await appendIntent(db, id, 0, INTENT, progress(1), 3_000)).toBe(true);
    const afterOne = await getMatch(db, id);
    expect(afterOne).toMatchObject({ seq: 1, intents: [INTENT], updatedAt: 3_000 });

    // Two writes racing on the same expectedSeq: exactly one wins and the log has no duplicate.
    const [first, second] = await Promise.all([
      appendIntent(db, id, 1, INTENT, progress(2), 3_100),
      appendIntent(db, id, 1, INTENT, progress(2), 3_100),
    ]);
    expect([first, second].sort()).toEqual([false, true]);
    expect(await getMatch(db, id)).toMatchObject({ seq: 2, intents: [INTENT, INTENT] });

    const result = { winner: "p1" as const, reason: "concede" as const };
    expect(
      await appendIntent(
        db,
        id,
        2,
        INTENT,
        progress(3, { status: "finished", result, finalHash: "final-hash" }),
        3_200,
      ),
    ).toBe(true);
    expect(await getMatch(db, id)).toMatchObject({
      seq: 3,
      status: "finished",
      result,
      finalHash: "final-hash",
    });
    expect(await appendIntent(db, randomUUID(), 0, INTENT, progress(1))).toBe(false);

    // Explicit helpers keep the same contract.
    expect(await setFinalHash(db, id, "other-hash", 3_300)).toBe(true);
    expect((await getMatch(db, id))?.finalHash).toBe("other-hash");
    expect(await setFinalHash(db, randomUUID(), "x")).toBe(false);
    expect(await updateMatchStatus(db, id, "playing", null, 3_400)).toBe(true);
    expect(await getMatch(db, id)).toMatchObject({ status: "playing", result: null });
    expect(await updateMatchStatus(db, randomUUID(), "finished", result)).toBe(false);
  });

  it("expires rooms and deletes their matches in cascade", async () => {
    const room = await createRoom(db, newRoomInput(), {
      id: randomUUID(),
      now: 1_000,
      roomTtlMs: 500,
    });
    const match = await createMatch(db, newMatchInput(randomUUID(), room.id));

    // findRoomByCode before expiry keeps both.
    expect(await findRoomByCode(db, room.code, 1_400)).not.toBeNull();
    expect(await getMatch(db, match.id)).not.toBeNull();

    // Past expiry: the room disappears and the match goes with it.
    expect(await findRoomByCode(db, room.code, 1_600)).toBeNull();
    expect(await getMatch(db, match.id)).toBeNull();
    expect(
      await db.select().from(onlineMatches).where(eq(onlineMatches.roomId, room.id)),
    ).toHaveLength(0);

    // Batch sweep removes only expired rooms; a direct room delete cascades too.
    const expired = await createRoom(db, newRoomInput(), {
      id: randomUUID(),
      now: 1_000,
      roomTtlMs: 100,
    });
    const expiredMatch = await createMatch(db, newMatchInput(randomUUID(), expired.id));
    const fresh = await createRoom(db, newRoomInput(), {
      id: randomUUID(),
      now: 10_000,
      roomTtlMs: 10_000,
    });
    const freshMatch = await createMatch(db, newMatchInput(randomUUID(), fresh.id));
    expect(await deleteExpiredRooms(db, 5_000)).toBeGreaterThanOrEqual(1);
    expect(await getMatch(db, expiredMatch.id)).toBeNull();
    expect(await getMatch(db, freshMatch.id)).not.toBeNull();
    await db.delete(onlineRooms).where(eq(onlineRooms.id, fresh.id));
    expect(await getMatch(db, freshMatch.id)).toBeNull();
    expect(
      await db.select().from(onlineMatches).where(eq(onlineMatches.id, freshMatch.id)),
    ).toHaveLength(0);
  });

  it("honors a shortened room expiry after updateRoom and removes the room with its match", async () => {
    const room = await seedRoom();
    const match = await createMatch(db, newMatchInput(randomUUID(), room.id));
    const shortened = (await updateRoom(db, { ...room, expiresAt: 2_000 }))!;
    expect(shortened.expiresAt).toBe(2_000);
    expect(await findRoomByCode(db, room.code, 1_999)).not.toBeNull();
    expect(await findRoomByCode(db, room.code, 2_000)).toBeNull();
    expect(await getMatch(db, match.id)).toBeNull();
  });

  it("rehydrates a stored real match through replay with the same defs and final hash", async () => {
    const p1 = await resolveDeckChoice({ kind: "starter", id: "annie" });
    const p2 = await resolveDeckChoice({ kind: "starter", id: "garen" });
    const config: GameConfigInput = {
      seed: 7,
      mode: "duel",
      players: { p1: p1.config, p2: p2.config },
      setup: "interactive",
    };
    const deckLists = { p1: p1.list, p2: p2.list };
    const defs = reconstructDefs(deckLists);
    const room = await seedRoom();
    const matchId = randomUUID();
    const created = await createMatch(db, {
      id: matchId,
      roomId: room.id,
      rematchOf: null,
      config,
      deckLists,
      defsHash: hashValue(defs),
      createdAt: 1_000,
    });
    expect(created.defsHash).toBe(hashValue(defs));

    const session = MatchSession.fromConfig(config, defs, deckLists, { matchId });
    let seq = 0;
    const applyOne = (preferConcede: boolean): Intent => {
      let seat: Seat | undefined;
      let pick: IntentInput | undefined;
      for (const candidate of ["p1", "p2"] as const) {
        const legal = session.legalFor(candidate);
        const found = preferConcede
          ? legal.find((intent) => intent.type === "concede")
          : legal.find((intent) => intent.type !== "concede");
        if (found !== undefined) {
          seat = candidate;
          pick = found;
          break;
        }
      }
      if (seat === undefined || pick === undefined) {
        throw new Error(`no legal intent (preferConcede=${String(preferConcede)})`);
      }
      const result = session.apply(seat, {
        intentId: `id-${seq}`,
        expectedSeq: seq,
        intent: pick,
      });
      if (!result.ok || result.duplicate) throw new Error("apply failed");
      const applied = session.reconstructIntents().at(-1)!;
      return applied;
    };

    for (let i = 0; i < 2; i += 1) {
      const applied = applyOne(false);
      expect(await appendIntent(db, matchId, seq, applied, progress(seq + 1), 2_000 + i)).toBe(
        true,
      );
      seq += 1;
    }
    const finished = applyOne(true);
    const state = session.state;
    expect(state.status.kind).toBe("finished");
    const result =
      state.status.kind === "finished"
        ? { winner: state.status.winner, reason: state.status.reason }
        : null;
    const finalHash = session.stateHash();
    expect(
      await appendIntent(
        db,
        matchId,
        seq,
        finished,
        progress(seq + 1, { status: "finished", result, finalHash }),
        2_100,
      ),
    ).toBe(true);

    const record = (await getMatch(db, matchId))!;
    expect(record).toMatchObject({
      seq: seq + 1,
      status: "finished",
      finalHash,
      result,
    });
    expect(record.intents).toHaveLength(seq + 1);

    const rehydrated = MatchSession.fromPersisted(record, reconstructDefs(record.deckLists));
    expect(rehydrated.stateHash()).toBe(finalHash);
    expect(rehydrated.state.seq).toBe(record.seq);
    expect(rehydrated.reconstructIntents()).toEqual(record.intents);

    // Definitions hash drift and final hash drift both surface as replay_drift.
    const badDefs = { ...record, defsHash: "tampered" };
    expect(() => MatchSession.fromPersisted(badDefs, reconstructDefs(record.deckLists))).toThrow(
      ReplayDriftError,
    );
    try {
      MatchSession.fromPersisted(badDefs, reconstructDefs(record.deckLists));
    } catch (error) {
      expect((error as ReplayDriftError).code).toBe("replay_drift");
    }
    expect(() =>
      MatchSession.fromPersisted(
        { ...record, finalHash: "tampered" },
        reconstructDefs(record.deckLists),
      ),
    ).toThrow(/hash/);
    try {
      MatchSession.fromPersisted(
        { ...record, finalHash: "tampered" },
        reconstructDefs(record.deckLists),
      );
    } catch (error) {
      expect((error as ReplayDriftError).code).toBe("replay_drift");
    }
  });
});

describe("PostgresOnlineStore", () => {
  it("implements OnlineStore over the repository with injected time, id and close", async () => {
    let now = 5_000;
    let closeCalls = 2;
    const store = new PostgresOnlineStore({
      db,
      now: () => now,
      newId: () => randomUUID(),
      roomTtlMs: 1_000,
      close: async () => {
        closeCalls += 1;
      },
    });
    const room = await store.createRoom({
      code: nextCode(),
      hostSeat: "p1",
      seats: { p1: { name: "Alice", tokenHash: "hash-1" } },
    });
    expect(room).toMatchObject({ createdAt: 5_000, updatedAt: 5_000, expiresAt: 6_000 });
    expect(await store.findRoomByCode(room.code)).toEqual(room);
    await expect(store.createRoom({ code: room.code, hostSeat: "p1", seats: {} })).rejects.toThrow(
      /already exists/,
    );

    now = 5_100;
    await store.updateRoom({ ...room, currentMatchId: null, rematchVotes: ["p1"] });
    expect((await store.findRoomByCode(room.code))?.rematchVotes).toEqual(["p1"]);
    await expect(
      store.updateRoom({
        ...room,
        id: randomUUID(),
      }),
    ).rejects.toThrow(/not found/);

    now = 5_200;
    const match = await store.createMatch(newMatchInput(randomUUID(), room.id));
    expect(match).toMatchObject({ seq: 0, intents: [], updatedAt: 5_200 });
    expect(await store.getMatch(match.id)).toEqual(match);
    const nextId = match.id;
    expect(await store.appendIntent(nextId, 1, INTENT, progress(1))).toBe(false);
    expect(await store.appendIntent(nextId, 0, INTENT, progress(1))).toBe(true);
    expect(await store.getMatch(nextId)).toMatchObject({ seq: 1, intents: [INTENT] });

    await store.close?.();
    await store.close?.();
    expect(closeCalls).toBe(3);
  });
});

describe("saved deck lookup for the online lobby", () => {
  it("resolves a stored deck by id and reports a malformed or missing id as null", async () => {
    const starter = STARTER_DECKS[1]!;
    const list: DeckList = {
      legend: starter.legend,
      champion: starter.champion,
      mainDeck: starter.mainDeck.map(({ name, count }) => ({ name, count })),
      runes: starter.runes.map(({ name, count }) => ({ name, count })),
      battlefields: [...starter.battlefields],
    };
    const created = await createDeck(db, { name: "DB Garen", list, isLegal: true });
    const lookup = createPostgresSavedDeckLookup(withDatabase(url, dbName));
    try {
      const resolved = await resolveDeckChoice(
        { kind: "saved", id: created.id },
        { getSavedDeck: lookup.getSavedDeck },
      );
      expect(resolved.name).toBe("DB Garen");
      expect(resolved.summary).toEqual({
        name: "DB Garen",
        legend: starter.legend,
        champion: starter.champion,
      });
      expect(await lookup.getSavedDeck("not-a-uuid")).toBeNull();
      expect(await lookup.getSavedDeck(randomUUID())).toBeNull();
    } finally {
      await lookup.close();
    }
  });
});
