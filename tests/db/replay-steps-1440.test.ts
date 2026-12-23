import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getMatchReplay } from "@/lib/db/match-replays";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeckChoice,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { frozenPlayback, readPackedReplay } from "@/lib/sim/replay/frozen";
import { backfillReplays } from "../../scripts/ops/backfill-replays";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_replay_steps_test", { url: requireDatabaseUrl() });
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
async function playAndSweep() {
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

  await manager.handleDisconnect(p1);
  await manager.handleDisconnect(p2);
  await manager.drain();
  now += 41_000;
  await manager.sweepExpired();
  expect(await store.getMatch(snapshot.matchId)).toBeNull();
  return { matchId: snapshot.matchId, finalHash, store };
}

const read = (matchId: string) => getMatchReplay(db, { matchId, accountId: A, admin: false });

const column = async (matchId: string) =>
  (await sql`select frozen_steps from match_replays where match_id = ${matchId}`)[0]
    ?.frozen_steps as Buffer | null | undefined;

async function waitForSteps(matchId: string) {
  await vi.waitFor(async () => expect((await column(matchId))?.length).toBeGreaterThan(0), {
    timeout: 20_000,
  });
}

const query = {
  query: async (text: string, values: unknown[] = []) => ({
    rows: (await sql.unsafe(text, values as never[])) as unknown as Record<string, unknown>[],
  }),
};

describe("stored replay steps (#1440)", () => {
  it("stores the steps when the match ends and serves them to the reader", async () => {
    const { matchId } = await playAndSweep();
    await waitForSteps(matchId);
    const found = (await read(matchId))!;
    const stored = readPackedReplay(found.steps)!;
    expect(stored.steps).toHaveLength(found.replay.intents.length + 1);
    const { timeline, frameAt } = frozenPlayback(stored, found.replay.players);
    expect(frameAt(timeline.steps.length - 1, true).winner).toBe("p2");
    expect(JSON.stringify(found)).not.toMatch(/persona|@|account/i);
  });

  it("backfills only what replays the same, and writes only with apply", async () => {
    const { matchId } = await playAndSweep();
    await waitForSteps(matchId);
    const { matchId: broken } = await playAndSweep();
    await waitForSteps(broken);
    await sql`update match_replays set frozen_steps = null`;
    await sql`update match_replays set final_hash = '0000000000000000' where match_id = ${broken}`;
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);

    const dry = await backfillReplays(query, { apply: false, log });
    expect(dry).toMatchObject({ ready: dry.pending - 1, skipped: 1 });
    expect(await column(matchId)).toBeNull();
    expect((await read(matchId))!.steps).toBeUndefined();

    await backfillReplays(query, { apply: true, log });
    expect((await column(matchId))!.length).toBeGreaterThan(0);
    expect(await column(broken)).toBeNull();
    expect(lines.join("\n")).toContain(`skip ${broken}: checkpoints differ`);
    expect(readPackedReplay((await read(matchId))!.steps)).not.toBeNull();
  });

  it("records and reads the match as before without the column", async () => {
    await sql`alter table match_replays drop column frozen_steps`;
    const { matchId } = await playAndSweep();
    const found = await vi.waitFor(async () => {
      const row = await read(matchId);
      expect(row).not.toBeNull();
      return row!;
    });
    expect(found.steps).toBeUndefined();
    expect(found.replay.intents.at(-1)).toMatchObject({ type: "concede" });
  });
});
