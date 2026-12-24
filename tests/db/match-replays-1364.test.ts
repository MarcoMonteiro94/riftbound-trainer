import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getMatchReplay, recordMatchReplay } from "@/lib/db/match-replays";
import { recordMatchHistory } from "@/lib/db/history";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeckChoice,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { loadReplayTimeline, replayDefinitions } from "@/lib/sim/replay";
import { replayTable } from "@/lib/sim/replay/table";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STRANGER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_replay_test", { url: requireDatabaseUrl() });
  sql = testDb.sql;
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.drop();
});

class TestConnection implements RoomConnection {
  readonly messages: ServerMessage[] = [];
  accountId?: string;
  constructor(readonly id: string) {}
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  close(): void {}
}

function snapshotOf(connection: TestConnection): MatchSnapshot {
  const message = connection.messages.findLast((entry) => entry.type === "matchStart");
  if (message?.type !== "matchStart") throw new Error("missing matchStart");
  return message.snapshot;
}

/** Cria a sala, começa, faz p1 conceder e devolve os ids; a sala some em seguida. */
async function playAndSweep(logger?: (event: string) => void) {
  let now = NOW;
  const store = new PostgresOnlineStore({ db, now: () => now });
  const errors: unknown[] = [];
  const manager = new RoomManager({
    store,
    now: () => now,
    onError: (error) => errors.push(error),
    sweepIntervalMs: 0,
    schedule: () => ({ cancel() {} }),
    actionTimeoutMs: 600_000,
    disconnectGraceMs: 600_000,
    verifyAccessToken: async (token) =>
      token === "tok-a"
        ? { id: A, email: null, beta: true }
        : token === "tok-b"
          ? { id: B, email: null, beta: true }
          : null,
  });
  const v = PROTOCOL_VERSION;
  const p1 = new TestConnection("p1");
  const p2 = new TestConnection("p2");
  const annie: DeckChoice = { kind: "starter", id: "annie" };
  const garen: DeckChoice = { kind: "starter", id: "garen" };
  const hello = (
    action: "create" | "join",
    extra: Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">,
  ) => ({ type: "hello", v, action, ...extra }) as const;

  await manager.handleMessage(
    p1,
    hello("create", { name: "Alice", seed: 7, authToken: "tok-a", deck: annie }),
  );
  const welcome = p1.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing p1 welcome");
  await manager.handleMessage(
    p2,
    hello("join", { roomCode: welcome.roomCode, name: "Bob", authToken: "tok-b", deck: garen }),
  );
  await manager.handleMessage(p1, { type: "ready", v, ready: true });
  await manager.handleMessage(p2, { type: "ready", v, ready: true });
  const snapshot = snapshotOf(p1);
  now += 4_000;
  await manager.handleMessage(p1, {
    type: "intent",
    v,
    intentId: `concede-${randomUUID()}`,
    expectedSeq: snapshot.seq,
    intent: { type: "concede", seat: "p1" },
  });
  expect(errors).toEqual([]);
  const finalHash = (await store.getMatch(snapshot.matchId))!.finalHash!;
  logger?.("finished");

  await manager.handleDisconnect(p1);
  await manager.handleDisconnect(p2);
  await manager.drain();
  now += 41_000;
  await manager.sweepExpired();
  expect(await store.getMatch(snapshot.matchId)).toBeNull();
  return { matchId: snapshot.matchId, finalHash, store };
}

const read = (matchId: string, accountId: string, admin = false) =>
  getMatchReplay(db, { matchId, accountId, admin });

describe("match replays (#1364)", () => {
  it("creates match_replays with RLS, no policies and no grants for anon/authenticated", async () => {
    const [table] = await sql`select relrowsecurity from pg_class where relname = 'match_replays'`;
    expect(table?.relrowsecurity).toBe(true);
    const policies = await sql`select 1 from pg_policies where tablename = 'match_replays'`;
    expect(policies).toHaveLength(0);
    const grants = await sql`
      select grantee from information_schema.role_table_grants
      where table_name = 'match_replays' and grantee in ('anon', 'authenticated')
    `;
    expect(grants).toHaveLength(0);
  });

  it("keeps a finished online match after the room is gone, with the same final hash", async () => {
    const { matchId, finalHash } = await playAndSweep();
    const stored = await vi.waitFor(async () => {
      const found = await read(matchId, B);
      expect(found).not.toBeNull();
      return found!;
    });
    expect(stored).toMatchObject({ matchId, viewerSeat: "p2", spectator: false });
    expect(stored.replay.finalHash).toBe(finalHash);
    expect(stored.replay.players).toEqual({ p1: "Alice", p2: "Bob" });
    expect(stored.replay.deckLists.p1.legend).toBe("Annie - Dark Child");

    const timeline = loadReplayTimeline(stored.replay, { viewer: "p2" });
    expect(timeline.status).toBe("ok");
    expect(timeline.steps.at(-1)!.player).toBe("Alice");

    // Outra conta abre pelo id exato (#1471); id inexistente não abre.
    expect(await read(matchId, STRANGER)).toMatchObject({ viewerSeat: "p1", spectator: true });
    expect(await read(randomUUID(), A)).toBeNull();
    expect(await read(matchId, STRANGER, true)).toMatchObject({
      viewerSeat: "p1",
      spectator: true,
    });
    // Nada de conta, e-mail ou persona na resposta.
    const body = JSON.stringify(stored);
    expect(body).not.toContain(A);
    expect(body).not.toContain(B);
    expect(body).not.toMatch(/persona|@|account/i);
  });

  it("keeps only the newest persona matches and every match with a person", async () => {
    const { matchId: human } = await playAndSweep();
    const sample = await vi.waitFor(async () => (await read(human, A))!.replay);
    const base = (await sql`select * from match_history where match_id = ${human}`)[0]!;
    const [first, second] = await sql`select id from personas order by id limit 2`;
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const matchId = randomUUID();
      ids.push(matchId);
      await recordMatchHistory(db, {
        matchId,
        roomId: randomUUID(),
        rematchOf: null,
        mode: "casual",
        season: "2026-12",
        startedAt: NOW + index,
        finishedAt: NOW + index * 1_000,
        durationMs: 1_000,
        endReason: "concede",
        winnerSeat: "p1",
        p1AccountId: null,
        p2AccountId: null,
        p1PersonaId: first!.id as string,
        p2PersonaId: second!.id as string,
        winnerAccountId: null,
        p1Deck: {
          source: "starter",
          deckId: null,
          name: String(base.p1_deck_name),
          legend: String(base.p1_legend),
          champion: String(base.p1_champion),
        },
        p2Deck: {
          source: "starter",
          deckId: null,
          name: String(base.p2_deck_name),
          legend: String(base.p2_legend),
          champion: String(base.p2_champion),
        },
        createdAt: NOW,
      });
      expect(await recordMatchReplay(db, matchId, sample, 2)).toBe(true);
    }
    const kept = await sql`select match_id from match_replays`;
    const keptIds = kept.map((row) => row.match_id as string);
    expect(keptIds).toEqual(expect.arrayContaining([human, ids[2]!, ids[3]!]));
    expect(keptIds).not.toContain(ids[0]);
    expect(keptIds).not.toContain(ids[1]);
  });

  it("puts the p2 player at the bottom of their own replay (#1424)", async () => {
    const { matchId } = await playAndSweep();
    const stored = await vi.waitFor(async () => {
      const found = await read(matchId, B);
      expect(found).not.toBeNull();
      return found!;
    });
    expect(stored.viewerSeat).toBe("p2");
    expect(stored.spectator).toBe(false);

    const { replay } = stored;
    const defs = replayDefinitions(replay.config);
    const timeline = loadReplayTimeline(replay, { viewer: "p2", defs });
    const { table } = replayTable(timeline.stateAt(timeline.lastReliableStep!), {
      replay,
      defs,
      names: { p1: "Alice", p2: "Bob" },
      viewer: "p2",
      openHands: true,
    });
    expect(table.you.seat).toBe("p2");
    expect(table.you.title).toBe("Bob");
    expect(table.opponent.seat).toBe("p1");
  });

  it("opens a match with a person to any signed-in account, seated at the shared seat (#1471)", async () => {
    const { matchId } = await playAndSweep();
    await vi.waitFor(async () => expect(await read(matchId, A)).not.toBeNull());
    const shared = (from?: "p1" | "p2") =>
      getMatchReplay(db, { matchId, accountId: STRANGER, admin: false, from });

    expect(await shared()).toMatchObject({ viewerSeat: "p1", spectator: true });
    expect(await shared("p2")).toMatchObject({ viewerSeat: "p2", spectator: true });
    // Quem jogou continua no próprio assento, peça o que pedir o link.
    expect(
      await getMatchReplay(db, { matchId, accountId: A, admin: false, from: "p2" }),
    ).toMatchObject({ viewerSeat: "p1", spectator: false });

    const body = (await shared("p2"))!;
    expect(
      Object.keys(body)
        .filter((key) => key !== "steps")
        .sort(),
    ).toEqual(["matchId", "replay", "spectator", "viewerSeat"]);
    expect(Object.keys(body.replay).sort()).toEqual([
      "cardArts",
      "checkpoints",
      "config",
      "cosmetics",
      "deckLists",
      "defsHash",
      "engineVersion",
      "finalHash",
      "intents",
      "players",
      "v",
    ]);
    const json = JSON.stringify(body);
    expect(json).not.toContain(A);
    expect(json).not.toContain(B);
    expect(json).not.toMatch(/persona|@|account|email/i);

    // Um lado só é pessoa: sem `from`, o assento dela; partida só de personas é só do admin.
    const setSeats = (p1: string | null, p2: string | null) =>
      sql`update match_history set p1_account_id = ${p1}, p2_account_id = ${p2},
          winner_account_id = case winner_seat when 'p1' then ${p1}::uuid else ${p2}::uuid end
          where match_id = ${matchId}`;
    await setSeats(null, B);
    expect(await shared()).toMatchObject({ viewerSeat: "p2", spectator: true });
    expect(await shared("p1")).toMatchObject({ viewerSeat: "p1" });
    await setSeats(A, null);
    expect(await shared()).toMatchObject({ viewerSeat: "p1" });
    await setSeats(null, null);
    expect(await shared()).toBeNull();
    expect(await read(matchId, STRANGER, true)).toMatchObject({ spectator: true });
  });

  it("changes nothing without the migration", async () => {
    await sql`drop table match_replays`;
    const events: string[] = [];
    const { matchId, store } = await playAndSweep((event) => events.push(event));
    expect(await store.getMatchHistory(matchId)).not.toBeNull();
    expect(await read(matchId, A)).toBeNull();
    const sample = { v: 1 } as never;
    await expect(recordMatchReplay(db, matchId, sample)).resolves.toBe(false);
  });
});
