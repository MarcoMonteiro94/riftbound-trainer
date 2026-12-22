import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeckChoice,
  type MatchHistoryInput,
  type MatchHistoryRecord,
  type MatchSnapshot,
  type RankedMatchInput,
  type ServerMessage,
} from "@/lib/sim/online";
import type { OnlineLogger } from "@/server/online/log";
import { RoomManager, type RoomConnection, type RoomManagerOptions } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;
const ACCOUNTS = {
  a: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  b: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
} as const;
const TOKENS: Readonly<Record<string, string>> = {
  "tok-a": ACCOUNTS.a,
  "tok-b": ACCOUNTS.b,
};
const verify = async (token: string) =>
  TOKENS[token] === undefined ? null : { id: TOKENS[token]!, email: null, beta: true };

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  accountId?: string;

  constructor(id: string) {
    this.id = id;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

interface LogEntry {
  readonly level: string;
  readonly event: string;
  readonly fields: Record<string, unknown>;
}

function fakeClock(start = 1_000) {
  let current = start;
  return {
    now: () => current,
    advance(ms: number) {
      current += ms;
    },
  };
}

function starterList(index = 0): DeckList {
  const deck = STARTER_DECKS[index]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

const ANNIE: DeckChoice = { kind: "starter", id: "annie" };
const GAREN: DeckChoice = { kind: "starter", id: "garen" };

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function latestSnapshot(connection: TestConnection): MatchSnapshot {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === "matchStart") return message.snapshot;
    if (message.type === "welcome" && message.snapshot !== undefined) return message.snapshot;
  }
  throw new Error("missing snapshot");
}

function latestSeq(connection: TestConnection): number {
  let seq: number | null = null;
  for (const message of connection.messages) {
    if (message.type === "matchStart") seq = message.snapshot.seq;
    else if (message.type === "welcome" && message.snapshot !== undefined)
      seq = message.snapshot.seq;
    else if (message.type === "state") seq = message.seq;
  }
  return seq ?? latestSnapshot(connection).seq;
}

interface FurnitureOptions {
  readonly now?: () => number;
  readonly store?: MemoryOnlineStore;
  readonly getSavedDeck?: RoomManagerOptions["getSavedDeck"];
  readonly logger?: OnlineLogger;
  readonly onError?: (error: unknown) => void;
}

function furniture(options: FurnitureOptions = {}) {
  const clock = options.now === undefined ? fakeClock() : null;
  const now = options.now ?? clock!.now;
  const store = options.store ?? new MemoryOnlineStore({ now });
  const logs: LogEntry[] = [];
  const errors: unknown[] = [];
  const logger: OnlineLogger = options.logger ?? {
    info: (event, fields) => logs.push({ level: "info", event, fields: fields ?? {} }),
    warn: (event, fields) => logs.push({ level: "warn", event, fields: fields ?? {} }),
    error: (event, fields) => logs.push({ level: "error", event, fields: fields ?? {} }),
  };
  const manager = new RoomManager({
    store,
    now,
    logger,
    onError: (error) => {
      errors.push(error);
      options.onError?.(error);
    },
    sweepIntervalMs: 0,
    schedule: () => ({ cancel() {} }),
    actionTimeoutMs: 600_000,
    disconnectGraceMs: 600_000,
    verifyAccessToken: verify,
    ...(options.getSavedDeck === undefined ? {} : { getSavedDeck: options.getSavedDeck }),
  });
  return { clock: clock ?? { now, advance: () => {} }, store, logs, errors, manager };
}

async function createPrivate(
  manager: RoomManager,
  options: {
    readonly practice?: boolean;
    readonly p1Token?: string;
    readonly p2Token?: string;
    readonly p1Deck?: DeckChoice;
    readonly p2Deck?: DeckChoice;
  } = {},
) {
  const p1 = new TestConnection("p1");
  await manager.handleMessage(
    p1,
    hello("create", {
      name: "Alice",
      seed: 7,
      ...(options.practice === undefined ? {} : { practice: options.practice }),
      ...(options.p1Token === undefined ? {} : { authToken: options.p1Token }),
      ...(options.p1Deck === undefined ? {} : { deck: options.p1Deck }),
    }),
  );
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome")
    throw new Error(`missing welcome for p1: ${JSON.stringify(p1.messages)}`);
  const code = welcome1.roomCode;
  const p2Created = new TestConnection("p2-create");
  await manager.handleMessage(
    p2Created,
    hello("join", {
      roomCode: code,
      name: "Bob",
      ...(options.p2Token === undefined ? {} : { authToken: options.p2Token }),
      ...(options.p2Deck === undefined ? {} : { deck: options.p2Deck }),
    }),
  );
  if (p2Created.messages.some((message) => message.type === "error")) {
    throw new Error(JSON.stringify(p2Created.messages));
  }
  const p2Welcome = p2Created.messages.find((message) => message.type === "welcome");
  if (p2Welcome?.type !== "welcome") throw new Error("missing welcome for p2");
  return {
    code,
    token1: welcome1.token!,
    token2: p2Welcome.token!,
    p1,
    p2: p2Created,
  };
}

async function readyBoth(
  manager: RoomManager,
  p1: TestConnection,
  p2: TestConnection,
): Promise<void> {
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
}

async function concede(
  manager: RoomManager,
  connection: TestConnection,
  seat: "p1" | "p2",
): Promise<void> {
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId: `concede-${seat}-${connection.messages.length}`,
    expectedSeq: latestSeq(connection),
    intent: { type: "concede", seat },
  });
}

function expectedRow(overrides: Partial<MatchHistoryRecord> = {}): MatchHistoryRecord {
  const annie = STARTER_DECKS[0]!;
  const garen = STARTER_DECKS[1]!;
  return {
    matchId: "match",
    roomId: "room",
    rematchOf: null,
    mode: "casual",
    season: "1970-01",
    startedAt: 1_000,
    finishedAt: 1_000,
    durationMs: 0,
    endReason: "concede",
    winnerSeat: "p2",
    p1AccountId: ACCOUNTS.a,
    p2AccountId: ACCOUNTS.b,
    p1PersonaId: null,
    p2PersonaId: null,
    winnerAccountId: ACCOUNTS.b,
    p1Deck: {
      source: "starter",
      deckId: null,
      name: annie.name,
      legend: annie.legend,
      champion: annie.champion,
    },
    p2Deck: {
      source: "starter",
      deckId: null,
      name: garen.name,
      legend: garen.legend,
      champion: garen.champion,
    },
    createdAt: 1_000,
    ...overrides,
  };
}

class FlakyHistoryStore extends MemoryOnlineStore {
  remainingFailures = 0;
  failAlways = false;
  attempts = 0;

  override async recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord> {
    this.attempts += 1;
    if (this.failAlways || this.remainingFailures > 0) {
      this.remainingFailures = Math.max(0, this.remainingFailures - 1);
      throw new Error("history store unavailable");
    }
    return super.recordMatchHistory(input);
  }
}

class RolloverClockStore extends MemoryOnlineStore {
  private readonly onRankedRecorded: () => void;

  constructor(options: { readonly now: () => number; readonly onRankedRecorded: () => void }) {
    super({ now: options.now });
    this.onRankedRecorded = options.onRankedRecorded;
  }

  override async recordRankedMatch(input: RankedMatchInput) {
    const result = await super.recordRankedMatch(input);
    this.onRankedRecorded();
    return result;
  }
}

class GatedHistoryStore extends MemoryOnlineStore {
  committed = false;
  private releaseHistory!: () => void;
  private readonly entered: Promise<void>;
  private readonly released: Promise<void>;

  constructor(options: { readonly now?: () => number } = {}) {
    super(options);
    let markEntered!: () => void;
    this.entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    this.released = new Promise<void>((resolve) => {
      this.releaseHistory = resolve;
    });
    this.markEntered = markEntered;
  }

  private readonly markEntered: () => void;

  async waitUntilEntered(): Promise<void> {
    await this.entered;
  }

  release(): void {
    this.releaseHistory();
  }

  override async recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord> {
    this.markEntered();
    await this.released;
    const record = await super.recordMatchHistory(input);
    this.committed = true;
    return record;
  }
}

describe("stats ingestion extension (#1046)", () => {
  it("records one row for a finished private casual room with two signed-in accounts", async () => {
    const f = furniture();
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    f.clock.advance(1_000);
    await readyBoth(f.manager, room.p1, room.p2);
    const snapshot = latestSnapshot(room.p1);
    const startedAt = f.clock.now();
    expect(startedAt).toBe(2_000);
    f.clock.advance(4_500);
    await concede(f.manager, room.p2, "p2");

    const rows = await f.store.listMatchHistory();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toEqual(
      expectedRow({
        matchId: snapshot.matchId,
        roomId: f.manager.runtime.roomsByCode.get(room.code)!.record.id,
        startedAt: 2_000,
        finishedAt: 6_500,
        durationMs: 4_500,
        winnerSeat: "p1",
        winnerAccountId: ACCOUNTS.a,
        createdAt: 6_500,
      }),
    );
    expect(f.logs).toContainEqual({
      level: "info",
      event: "stats_ingest_recorded",
      fields: { matchId: snapshot.matchId, mode: "casual", season: "1970-01" },
    });
    expect(JSON.stringify(f.logs)).not.toMatch(/Alice|Bob|tok-a|tok-b/);
    expect(await f.store.getMatchHistory(snapshot.matchId)).toEqual(row);
    expect(await f.store.getMatchHistorySummary({ accountId: ACCOUNTS.a })).toEqual({
      games: 1,
      byMode: { casual: 1, ranked: 0 },
      account: {
        accountId: ACCOUNTS.a,
        games: 1,
        wins: 1,
        losses: 0,
        byMode: {
          casual: { games: 1, wins: 1, losses: 0 },
          ranked: { games: 0, wins: 0, losses: 0 },
        },
      },
    });
  });

  it("records ranked matches with a UTC season coherent with ranked_matches across a year boundary", async () => {
    const start = Date.UTC(2026, 11, 31, 23, 59, 59, 500);
    const clock = fakeClock(start);
    const f = furniture({ now: clock.now });
    const p1 = new TestConnection("ranked-p1");
    const p2 = new TestConnection("ranked-p2");
    await f.manager.handleMessage(p1, {
      type: "queue",
      v: V,
      action: "join",
      mode: "ranked",
      name: "Alice",
      authToken: "tok-a",
      deck: ANNIE,
    });
    await f.manager.handleMessage(p2, {
      type: "queue",
      v: V,
      action: "join",
      mode: "ranked",
      name: "Bob",
      authToken: "tok-b",
      deck: GAREN,
    });
    const snapshot = latestSnapshot(p1);
    const room = [...f.manager.runtime.roomsByCode.values()][0]!;
    expect(room.record.mode).toBe("ranked");
    clock.advance(1_000);
    await concede(f.manager, p1, "p1");

    const rows = await f.store.listMatchHistory({ mode: "ranked" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      matchId: snapshot.matchId,
      mode: "ranked",
      season: "2027-01",
      startedAt: start,
      finishedAt: start + 1_000,
      durationMs: 1_000,
      endReason: "concede",
      winnerSeat: "p2",
      p1AccountId: ACCOUNTS.a,
      p2AccountId: ACCOUNTS.b,
      winnerAccountId: ACCOUNTS.b,
    });
    const ranked = await f.store.listRankedMatches({ season: "2027-01" });
    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({
      matchId: snapshot.matchId,
      season: rows[0]!.season,
      createdAt: start + 1_000,
    });
    expect(await f.store.listMatchHistory({ season: "2026-12" })).toEqual([]);
  });

  it("uses one finish timestamp for ranked and match_history across a UTC month rollover", async () => {
    const start = Date.UTC(2026, 11, 31, 23, 59, 50, 0);
    const beforeMidnight = Date.UTC(2026, 11, 31, 23, 59, 59, 900);
    const afterMidnight = Date.UTC(2027, 0, 1, 0, 0, 0, 0);
    let current = start;
    const now = () => current;
    const store = new RolloverClockStore({
      now,
      onRankedRecorded: () => {
        current = afterMidnight;
      },
    });
    const f = furniture({ store, now });
    const p1 = new TestConnection("rollover-p1");
    const p2 = new TestConnection("rollover-p2");
    await f.manager.handleMessage(p1, {
      type: "queue",
      v: V,
      action: "join",
      mode: "ranked",
      name: "Alice",
      authToken: "tok-a",
      deck: ANNIE,
    });
    await f.manager.handleMessage(p2, {
      type: "queue",
      v: V,
      action: "join",
      mode: "ranked",
      name: "Bob",
      authToken: "tok-b",
      deck: GAREN,
    });
    const snapshot = latestSnapshot(p1);
    current = beforeMidnight;
    await concede(f.manager, p1, "p1");

    expect(current).toBe(afterMidnight);
    const history = await store.getMatchHistory(snapshot.matchId);
    expect(history).toMatchObject({
      matchId: snapshot.matchId,
      mode: "ranked",
      season: "2026-12",
      startedAt: start,
      finishedAt: beforeMidnight,
      durationMs: beforeMidnight - start,
    });
    const ranked = await store.listRankedMatches({ season: "2026-12" });
    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({
      matchId: snapshot.matchId,
      season: history?.season,
      createdAt: beforeMidnight,
    });
    expect(await store.listRankedMatches({ season: "2027-01" })).toEqual([]);
    expect(await store.listMatchHistory({ season: "2027-01" })).toEqual([]);
  });

  it("ignores practice rooms even with two signed-in accounts", async () => {
    const f = furniture();
    const room = await createPrivate(f.manager, {
      practice: true,
      p1Token: "tok-a",
      p2Token: "tok-b",
    });
    await readyBoth(f.manager, room.p1, room.p2);
    await concede(f.manager, room.p1, "p1");
    expect(await f.store.listMatchHistory()).toEqual([]);
    expect(f.logs).toContainEqual({
      level: "info",
      event: "stats_ingest_skipped",
      fields: { matchId: latestSnapshot(room.p1).matchId, reason: "practice" },
    });
  });

  it("rejects guests and skips equal accounts without leaking PII", async () => {
    const guest = furniture();
    const guestP1 = new TestConnection("guest-p1");
    await guest.manager.handleMessage(
      guestP1,
      hello("create", { name: "Alice", seed: 7, authToken: "tok-a" }),
    );
    const guestWelcome = guestP1.messages.find((message) => message.type === "welcome");
    expect(guestWelcome?.type).toBe("welcome");
    if (guestWelcome?.type !== "welcome") return;
    const guestP2 = new TestConnection("guest-p2");
    await guest.manager.handleMessage(
      guestP2,
      hello("join", { roomCode: guestWelcome.roomCode, name: "Bob" }),
    );
    expect(guestP2.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });
    expect(await guest.store.listMatchHistory()).toEqual([]);
    expect(JSON.stringify(guest.logs)).not.toMatch(/Alice|Bob|tok-a|tok-b/);
    expect(JSON.stringify(guest.logs)).not.toContain(ACCOUNTS.a);

    const same = furniture();
    const sameRoom = await createPrivate(same.manager, {
      p1Token: "tok-a",
      p2Token: "tok-a",
    });
    await readyBoth(same.manager, sameRoom.p1, sameRoom.p2);
    await concede(same.manager, sameRoom.p1, "p1");
    expect(await same.store.listMatchHistory()).toEqual([]);
    expect(
      same.logs.find(
        (entry) => entry.event === "stats_ingest_skipped" && entry.fields.reason === "same_account",
      ),
    ).toMatchObject({ fields: { matchId: latestSnapshot(sameRoom.p1).matchId } });
  });

  it("does not record abandoned rooms or leave before a result", async () => {
    const f = furniture();
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    const matchId = latestSnapshot(room.p1).matchId;
    await f.manager.handleMessage(room.p1, { type: "leave", v: V });
    await f.manager.handleMessage(room.p2, { type: "leave", v: V });
    expect(await f.store.listMatchHistory()).toEqual([]);
    expect(await f.store.getMatchHistory(matchId)).toBeNull();
    expect(f.logs.filter((entry) => entry.event === "stats_ingest_failed")).toEqual([]);
  });

  it("commits match_history before broadcasting the finished state and room", async () => {
    const gated = new GatedHistoryStore({ now: () => 1_000 });
    const f = furniture({ store: gated });
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    const matchId = latestSnapshot(room.p1).matchId;

    const finish = concede(f.manager, room.p1, "p1");
    await gated.waitUntilEntered();

    const finishedStateEarly = room.p1.messages.some(
      (message) => message.type === "state" && message.view.status.kind === "finished",
    );
    const finishedRoomEarly = room.p1.messages.some(
      (message) => message.type === "room" && message.room.status === "finished",
    );
    expect(finishedStateEarly).toBe(false);
    expect(finishedRoomEarly).toBe(false);
    expect(gated.committed).toBe(false);
    expect(await gated.getMatchHistory(matchId)).toBeNull();

    gated.release();
    await finish;

    const roomMessage = room.p1.messages.filter((message) => message.type === "room").at(-1);
    expect(roomMessage?.type === "room" ? roomMessage.room.status : null).toBe("finished");
    expect(roomMessage?.type === "room" ? roomMessage.room.historyAvailable : null).toBe(true);
    const state = room.p1.messages.filter((message) => message.type === "state").at(-1);
    expect(state?.type === "state" ? state.view.status.kind : null).toBe("finished");
    expect(await gated.getMatchHistory(matchId)).not.toBeNull();
  });

  it("is idempotent on double finish and retries a short store failure once", async () => {
    const flaky = new FlakyHistoryStore({ now: () => 1_000 });
    flaky.remainingFailures = 1;
    const f = furniture({ store: flaky });
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    await concede(f.manager, room.p1, "p1");
    expect(flaky.attempts).toBe(2);
    expect(await flaky.listMatchHistory()).toHaveLength(1);
    expect(f.logs.filter((entry) => entry.event === "stats_ingest_failed")).toEqual([]);
    const finishedRoom = room.p1.messages.filter((message) => message.type === "room").at(-1);
    expect(finishedRoom?.type === "room" ? finishedRoom.room.historyAvailable : null).toBe(true);

    const activeRoom = f.manager.runtime.roomsByCode.get(room.code)!;
    await f.manager.runtime.notifyMatchFinished(activeRoom, activeRoom.session!);
    await f.manager.runtime.notifyMatchFinished(activeRoom, activeRoom.session!);
    expect(await flaky.listMatchHistory()).toHaveLength(1);
    expect(activeRoom.historyAvailable).toBe(true);
  });

  it("logs a structured failure without PII and still delivers the finished state", async () => {
    const failing = new FlakyHistoryStore({ now: () => 1_000 });
    failing.failAlways = true;
    const f = furniture({ store: failing });
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    await concede(f.manager, room.p1, "p1");
    expect(await failing.listMatchHistory()).toEqual([]);
    const failure = f.logs.find((entry) => entry.event === "stats_ingest_failed");
    expect(failure).toMatchObject({ level: "error" });
    expect(failure?.fields).toMatchObject({
      matchId: latestSnapshot(room.p1).matchId,
      reason: "store_error",
    });
    const serialized = JSON.stringify(f.logs);
    expect(serialized).not.toMatch(/Alice|Bob|tok-a|tok-b/);
    expect(serialized).not.toContain(ACCOUNTS.a);
    expect(serialized).not.toContain(ACCOUNTS.b);
    const state = room.p1.messages.filter((message) => message.type === "state").at(-1);
    expect(state?.type === "state" ? state.view.status.kind : null).toBe("finished");
    const roomMessage = room.p1.messages.filter((message) => message.type === "room").at(-1);
    expect(roomMessage?.type === "room" ? roomMessage.room.historyAvailable : null).toBe(false);
  });

  it("rehydrates a finished room with history availability derived from match_history", async () => {
    const present = furniture();
    const presentRoom = await createPrivate(present.manager, {
      p1Token: "tok-a",
      p2Token: "tok-b",
    });
    await readyBoth(present.manager, presentRoom.p1, presentRoom.p2);
    await concede(present.manager, presentRoom.p1, "p1");
    const presentMatchId = latestSnapshot(presentRoom.p1).matchId;
    const reloaded = new RoomManager({
      store: present.store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      actionTimeoutMs: 600_000,
      disconnectGraceMs: 600_000,
      verifyAccessToken: verify,
    });
    const resumed = new TestConnection("resume-present");
    await reloaded.handleMessage(
      resumed,
      hello("resume", {
        roomCode: presentRoom.code,
        token: presentRoom.token1,
        authToken: "tok-a",
      }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type === "welcome" ? welcome.room.historyAvailable : null).toBe(true);
    expect(await present.store.getMatchHistory(presentMatchId)).not.toBeNull();

    const missing = new FlakyHistoryStore({ now: () => 1_000 });
    missing.failAlways = true;
    const failed = furniture({ store: missing });
    const failedRoom = await createPrivate(failed.manager, {
      p1Token: "tok-a",
      p2Token: "tok-b",
    });
    await readyBoth(failed.manager, failedRoom.p1, failedRoom.p2);
    await concede(failed.manager, failedRoom.p1, "p1");
    const reloadedFailed = new RoomManager({
      store: missing,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      actionTimeoutMs: 600_000,
      disconnectGraceMs: 600_000,
      verifyAccessToken: verify,
    });
    const resumedFailed = new TestConnection("resume-missing");
    await reloadedFailed.handleMessage(
      resumedFailed,
      hello("resume", {
        roomCode: failedRoom.code,
        token: failedRoom.token1,
        authToken: "tok-a",
      }),
    );
    const failedWelcome = resumedFailed.messages.find((message) => message.type === "welcome");
    expect(failedWelcome?.type === "welcome" ? failedWelcome.room.historyAvailable : null).toBe(
      false,
    );
  });

  it("records another row on rematch chained by rematchOf", async () => {
    const f = furniture();
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    const firstMatchId = latestSnapshot(room.p1).matchId;
    await concede(f.manager, room.p1, "p1");
    await f.manager.handleMessage(room.p1, { type: "rematch", v: V });
    await f.manager.handleMessage(room.p2, { type: "rematch", v: V });
    const secondMatchId = latestSnapshot(room.p1).matchId;
    expect(secondMatchId).not.toBe(firstMatchId);
    await concede(f.manager, room.p2, "p2");

    const rows = await f.store.listMatchHistory();
    expect(rows).toHaveLength(2);
    const second = rows.find((row) => row.matchId === secondMatchId)!;
    expect(second).toMatchObject({
      rematchOf: firstMatchId,
      winnerSeat: "p1",
      winnerAccountId: ACCOUNTS.a,
    });
  });

  it("keeps the history row after the room and match are swept past 40s", async () => {
    const f = furniture();
    const room = await createPrivate(f.manager, { p1Token: "tok-a", p2Token: "tok-b" });
    await readyBoth(f.manager, room.p1, room.p2);
    const matchId = latestSnapshot(room.p1).matchId;
    await concede(f.manager, room.p1, "p1");
    expect(await f.store.listMatchHistory()).toHaveLength(1);
    await f.manager.handleDisconnect(room.p1);
    await f.manager.handleDisconnect(room.p2);
    await f.manager.drain();

    f.clock.advance(41_000);
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(room.code)).toBeNull();
    expect(await f.store.getMatch(matchId)).toBeNull();
    expect(await f.store.getMatchHistory(matchId)).not.toBeNull();
    expect(await f.store.listMatchHistory()).toHaveLength(1);
  });

  it("persists deckMeta at match start and restores saved/custom decks after rehydrate", async () => {
    const savedId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const savedList = starterList(1);
    const now = fakeClock();
    const f = furniture({
      now: now.now,
      getSavedDeck: async (id) =>
        id === savedId ? { name: "My Saved Deck", list: savedList } : null,
    });
    const room = await createPrivate(f.manager, {
      p1Token: "tok-a",
      p2Token: "tok-b",
      p1Deck: { kind: "saved", id: savedId },
      p2Deck: { kind: "list", list: starterList(0) },
    });
    await readyBoth(f.manager, room.p1, room.p2);
    const matchId = latestSnapshot(room.p1).matchId;
    const stored = await f.store.getMatch(matchId);
    expect(stored?.deckMeta).toEqual({
      p1: {
        source: "saved",
        deckId: savedId,
        name: "My Saved Deck",
        legend: savedList.legend,
        champion: savedList.champion,
      },
      p2: {
        source: "custom",
        deckId: null,
        name: "Player 2 deck",
        legend: starterList(0).legend,
        champion: starterList(0).champion,
      },
    });

    // Simulate a process restart: a new manager rehydrates room/match from the store.
    const restarted = new RoomManager({
      store: f.store,
      now: now.now,
      onError: () => {},
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      actionTimeoutMs: 600_000,
      disconnectGraceMs: 600_000,
      verifyAccessToken: verify,
    });
    const p1 = new TestConnection("restart-p1");
    await restarted.handleMessage(
      p1,
      hello("resume", { roomCode: room.code, token: room.token1, authToken: "tok-a" }),
    );
    const p2 = new TestConnection("restart-p2");
    await restarted.handleMessage(
      p2,
      hello("resume", { roomCode: room.code, token: room.token2, authToken: "tok-b" }),
    );
    const view = restarted.runtime.roomView(restarted.runtime.roomsByCode.get(room.code)!);
    expect(view.seats.p1?.deck).toEqual({
      name: "My Saved Deck",
      legend: savedList.legend,
      champion: savedList.champion,
    });
    expect(view.seats.p2?.deck?.name).toBe("Player 2 deck");

    await concede(restarted, p1, "p1");
    const rows = await f.store.listMatchHistory();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      matchId,
      p1Deck: {
        source: "saved",
        deckId: savedId,
        name: "My Saved Deck",
        legend: savedList.legend,
        champion: savedList.champion,
      },
      p2Deck: {
        source: "custom",
        deckId: null,
        name: "Player 2 deck",
        legend: starterList(0).legend,
        champion: starterList(0).champion,
      },
    });
  });
});
