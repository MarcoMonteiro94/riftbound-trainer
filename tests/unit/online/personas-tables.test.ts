import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  seasonFor,
  type ServerMessage,
} from "@/lib/sim/online";
import { TEST_NICKS, testNick } from "./persona-test-nicks";
import {
  heuristicPersonaPlayer,
  PERSONAS,
  PERSONA_RANKED_IDS,
  type Persona,
  type PersonaPlayer,
  type PersonaSettings,
} from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { applyIntentEnvelope } from "@/server/online/room-match";

const V = PROTOCOL_VERSION;
const NOON = Date.UTC(2026, 11, 22, 12, 0, 0);

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly accountId?: string;
  readonly messages: ServerMessage[] = [];

  constructor(id: string, accountId?: string) {
    this.id = id;
    if (accountId !== undefined) this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

class TableStore extends MemoryOnlineStore {
  schemaReady = true;
  override async personaSchemaReady(): Promise<boolean> {
    return this.schemaReady;
  }
}

interface Scheduled {
  readonly at: number;
  readonly order: number;
  readonly ms: number;
  readonly callback: () => void;
  cancelled: boolean;
}

interface Clock {
  now(): number;
  set(at: number): void;
  advance(ms: number): void;
}

function makeClock(start = NOON): Clock {
  let current = start;
  return {
    now: () => current,
    set(at: number) {
      current = at;
    },
    advance(ms: number) {
      current += ms;
    },
  };
}

interface HarnessOptions {
  readonly clock?: Clock;
  readonly store?: TableStore;
  readonly tables?: number;
  readonly enabled?: boolean;
  readonly pauseTables?: boolean;
  readonly rankedMatches?: boolean;
  readonly maxConcurrentMatches?: number;
  readonly waitMinMs?: number;
  readonly waitMaxMs?: number;
  readonly ticketTtlMs?: number;
  readonly turnTimeScale?: number;
  readonly random?: () => number;
  readonly catalog?: readonly Persona[];
  readonly personaPlayer?: PersonaPlayer;
}

interface Harness {
  readonly clock: Clock;
  readonly store: TableStore;
  readonly schedules: Scheduled[];
  readonly manager: RoomManager;
  readonly queue: QueueService;
  readonly logs: { readonly event: string; readonly fields: Record<string, unknown> }[];
}

/**
 * Para os testes que jogam partidas inteiras: eles medem o agendador, não o
 * jogador, e o planejador levaria dezenas de segundos por partida.
 */
const FAST_PLAYER = { personaPlayer: heuristicPersonaPlayer } as const;

function makeHarness(options: HarnessOptions = {}): Harness {
  const clock = options.clock ?? makeClock();
  let order = 0;
  const schedules: Scheduled[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item: Scheduled = {
      at: clock.now() + Math.max(0, ms),
      order: ++order,
      ms,
      callback,
      cancelled: false,
    };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const store = options.store ?? new TableStore({ personaNicks: TEST_NICKS, now: clock.now });
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const persona: PersonaSettings = {
    enabled: options.enabled ?? true,
    maxConcurrentMatches: options.maxConcurrentMatches ?? 3,
    tables: options.tables ?? 2,
    pauseTables: options.pauseTables ?? true,
    rankedMatches: options.rankedMatches ?? false,
    waitMinMs: options.waitMinMs ?? 0,
    waitMaxMs: options.waitMaxMs ?? 0,
    turnTimeScale: options.turnTimeScale ?? 1,
    tableTimeScale: 1,
    rematchRefuseRate: 0,
  };
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    persona,
    ...(options.personaPlayer === undefined ? {} : { personaPlayer: options.personaPlayer }),
    logger: {
      info: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      warn: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      error: (event, fields) => logs.push({ event, fields: fields ?? {} }),
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    schedule,
    personaRandom: options.random ?? (() => 0.5),
    ...(options.catalog === undefined ? {} : { personaCatalog: options.catalog }),
    ...(options.ticketTtlMs === undefined ? {} : { ticketTtlMs: options.ticketTtlMs }),
  });
  return { clock, store, schedules, manager, queue, logs };
}

async function advance(harness: Harness, ms: number): Promise<void> {
  const { clock, schedules, manager } = harness;
  const target = clock.now() + ms;
  let guard = 0;
  for (;;) {
    const next = schedules
      .filter((item) => !item.cancelled && item.at <= target)
      .sort((a, b) => a.at - b.at || a.order - b.order)[0];
    if (next === undefined) break;
    next.cancelled = true;
    clock.set(next.at);
    next.callback();
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
    guard += 1;
    if (guard > 50_000) throw new Error("advance: too many scheduled callbacks");
  }
  clock.set(target);
  await manager.drain();
}

async function joinQueue(
  harness: Harness,
  connection: TestConnection,
  options: {
    readonly name?: string;
    readonly mode?: "casual" | "ranked";
    readonly deck?: { readonly kind: "starter"; readonly id: "annie" | "garen" };
  } = {},
): Promise<void> {
  await harness.manager.handleMessage(connection, {
    type: "queue",
    v: V,
    action: "join",
    name: options.name ?? connection.id,
    deck: options.deck ?? { kind: "starter", id: "annie" },
    ...(options.mode === undefined ? {} : { mode: options.mode }),
  });
}

function queueMessages(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "queue" }> => message.type === "queue",
  );
}

function tableRooms(harness: Harness) {
  return [...harness.manager.runtime.roomsByCode.values()].filter(
    (room) =>
      room.status === "playing" &&
      room.seats.p1?.personaId !== undefined &&
      room.seats.p2?.personaId !== undefined,
  );
}

function playingPersonaIds(harness: Harness): string[] {
  const ids: string[] = [];
  for (const room of harness.manager.runtime.roomsByCode.values()) {
    if (room.status !== "playing") continue;
    for (const seat of ["p1", "p2"] as const) {
      const id = room.seats[seat]?.personaId;
      if (id !== undefined) ids.push(id);
    }
  }
  return ids;
}

describe("#1317 persona x persona tables scheduler", () => {
  it("starts at most N persona tables with distinct personas and alternates Casual/Ranked", async () => {
    const harness = makeHarness({ tables: 2, turnTimeScale: 1 });
    await advance(harness, 0);
    const rooms = tableRooms(harness);
    expect(rooms).toHaveLength(2);
    expect(rooms.map((room) => room.record.mode).sort()).toEqual(["casual", "ranked"]);
    const ids = playingPersonaIds(harness);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const room of rooms) {
      const p1 = room.seats.p1!.personaId!;
      const p2 = room.seats.p2!.personaId!;
      expect(p1).not.toBe(p2);
      expect(room.seats.p1!.name).toBe(testNick(p1));
      expect(room.seats.p2!.name).toBe(testNick(p2));
      expect(room.record.seats.p1?.personaId).toBe(p1);
      expect(room.record.seats.p2?.personaId).toBe(p2);
      // Never a client token or label about personas in the room view.
      expect(JSON.stringify(harness.manager.runtime.roomView(room))).not.toContain("personaId");
    }
    expect(harness.logs.filter((entry) => entry.event === "persona_table_started")).toHaveLength(2);
    harness.queue.close();
  });

  it("respects configurable limits: 0 or disabled starts no table", async () => {
    const off = makeHarness({ tables: 0 });
    await advance(off, 0);
    expect(tableRooms(off)).toHaveLength(0);

    const disabled = makeHarness({ enabled: false, tables: 2 });
    await advance(disabled, 0);
    expect(tableRooms(disabled)).toHaveLength(0);
  });

  it("gives a waiting human priority without ending tables already in progress", async () => {
    const harness = makeHarness({
      tables: 2,
      waitMinMs: 1_000_000,
      waitMaxMs: 1_000_000,
      ticketTtlMs: 10_000_000,
      turnTimeScale: 0.001,
      // Só a prioridade da fila; a pausa tem os testes dela (#1356).
      pauseTables: false,
      ...FAST_PLAYER,
    });
    await advance(harness, 0);
    const initial = tableRooms(harness);
    expect(initial).toHaveLength(2);
    const initialCodes = new Set(initial.map((room) => room.record.code));
    const initialMatchIds = initial.map((room) => room.session!.matchId).sort();
    const rankedRoom = initial.find((room) => room.record.mode === "ranked")!;
    const season = seasonFor(harness.clock.now());

    const alice = new TestConnection("alice", "account-alice");
    const bob = new TestConnection("bob", "account-bob");
    await joinQueue(harness, alice, { name: "Alice", mode: "casual" });
    await joinQueue(harness, bob, { name: "Bob", mode: "ranked" });
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "waiting", mode: "casual" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "waiting", mode: "ranked" });
    await advance(harness, 0);

    // Waiting humans neither end the tables in progress nor create history/Elo.
    expect(tableRooms(harness)).toHaveLength(2);
    expect(new Set(tableRooms(harness).map((room) => room.record.code))).toEqual(initialCodes);
    for (const room of tableRooms(harness)) expect(room.status).toBe("playing");
    expect(harness.queue.pendingCount).toBe(2);
    expect(await harness.store.listMatchHistory()).toHaveLength(0);
    expect(await harness.store.listRankedMatches({ season })).toHaveLength(0);
    for (const seat of ["p1", "p2"] as const) {
      const personaId = rankedRoom.seats[seat]!.personaId!;
      expect(
        await harness.store.getRankedProfile(PERSONA_RANKED_IDS[personaId]!, season),
      ).toBeNull();
    }

    // The in-progress tables keep playing while the people wait, still with no
    // synthetic concede, history or Elo.
    const beforeSeq = new Map(
      tableRooms(harness).map((room) => [room.record.code, room.session!.seq]),
    );
    await advance(harness, 20);
    for (const room of tableRooms(harness)) {
      expect(room.session!.seq).toBeGreaterThan(beforeSeq.get(room.record.code)!);
      expect(room.session!.reconstructIntents().some((intent) => intent.type === "concede")).toBe(
        false,
      );
    }
    expect(await harness.store.listMatchHistory()).toHaveLength(0);
    expect(await harness.store.listRankedMatches({ season })).toHaveLength(0);

    // Let both in-progress tables reach their normal end.
    let waited = 0;
    while (tableRooms(harness).length > 0 && waited < 30_000) {
      await advance(harness, 1_000);
      waited += 1_000;
    }
    expect(tableRooms(harness)).toHaveLength(0);
    const history = await harness.store.listMatchHistory();
    expect(history.map((row) => row.matchId).sort()).toEqual(initialMatchIds);
    expect(await harness.store.listRankedMatches({ season })).toHaveLength(1);

    // The freed slots are not refilled while anyone still waits.
    await advance(harness, 0);
    expect(tableRooms(harness)).toHaveLength(0);

    // Alice leaves, Bob still waits: still no new tables.
    await harness.manager.handleMessage(alice, {
      type: "queue",
      v: V,
      action: "cancel",
    });
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "cancelled" });
    await advance(harness, 0);
    expect(tableRooms(harness)).toHaveLength(0);
    expect(harness.queue.pendingCount).toBe(1);

    // Bob is paired with Carol (human x human): the queue empties and the slots
    // are refilled.
    const carol = new TestConnection("carol", "account-carol");
    await joinQueue(harness, carol, { name: "Carol", mode: "ranked" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "matched", mode: "ranked" });
    expect(queueMessages(carol).at(-1)).toMatchObject({ state: "matched", mode: "ranked" });
    await advance(harness, 0);
    const refilled = tableRooms(harness);
    expect(refilled).toHaveLength(2);
    for (const room of refilled) expect(initialCodes.has(room.record.code)).toBe(false);
    harness.queue.close();
  }, 30_000);

  it("never pairs a persona with itself or lets one play two matches at once", async () => {
    // Only 3 personas free: a second table cannot start without repeating one.
    const catalog = PERSONAS.slice(0, 3);
    const harness = makeHarness({ tables: 2, catalog, random: () => 0 });
    await advance(harness, 0);
    const rooms = tableRooms(harness);
    expect(rooms).toHaveLength(1);
    const ids = playingPersonaIds(harness);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(2);

    // A human persona match picks from the remaining free persona only.
    const alice = new TestConnection("alice", "account-alice");
    await joinQueue(harness, alice, { name: "Alice", mode: "casual" });
    await advance(harness, 0);
    const humanRoom = [...harness.manager.runtime.roomsByCode.values()].find(
      (room) => room.status === "playing" && room.seats.p1?.personaId === undefined,
    );
    expect(humanRoom).toBeTruthy();
    const allIds = playingPersonaIds(harness);
    expect(allIds).toHaveLength(3);
    expect(new Set(allIds).size).toBe(3);
    // Table personas never overlap the human match persona.
    expect(rooms[0]!.seats.p1!.personaId).not.toBe(humanRoom!.seats.p2!.personaId);
    expect(rooms[0]!.seats.p2!.personaId).not.toBe(humanRoom!.seats.p2!.personaId);
    harness.queue.close();
  });

  it("plays a Ranked persona x persona table to the end and applies Elo to both once", async () => {
    const harness = makeHarness({ tables: 2, turnTimeScale: 0.001, ...FAST_PLAYER });
    await advance(harness, 0);
    const initialTables = tableRooms(harness);
    const ranked = initialTables.find((room) => room.record.mode === "ranked")!;
    const casual = initialTables.find((room) => room.record.mode === "casual")!;
    expect(ranked).toBeTruthy();
    const p1 = ranked.seats.p1!.personaId!;
    const p2 = ranked.seats.p2!.personaId!;
    const matchId = ranked.session!.matchId;
    // Stop the scheduler so no other Ranked table starts while this one plays,
    // and end the casual table early so only the Ranked match consumes CPU.
    harness.queue.close();
    await applyIntentEnvelope(harness.manager.runtime, casual, "p1", {
      intentId: "test-end-casual",
      expectedSeq: casual.session!.seq,
      intent: { type: "concede", seat: "p1" },
    });
    expect(casual.status).toBe("finished");

    // Let the personas play the whole Ranked match on the fake clock.
    let waited = 0;
    while (ranked.status === "playing" && waited < 120_000) {
      await advance(harness, 5_000);
      waited += 5_000;
    }
    expect(ranked.status, `ranked match finished after ${waited} ms simulated`).toBe("finished");
    const status = ranked.session!.state.status;
    expect(status.kind).toBe("finished");
    if (status.kind !== "finished") throw new Error("match did not finish");
    const season = seasonFor(harness.clock.now());
    const rankedP1 = PERSONA_RANKED_IDS[p1]!;
    const rankedP2 = PERSONA_RANKED_IDS[p2]!;
    const winner = status.winner === "p1" ? p1 : p2;
    const loser = status.winner === "p1" ? p2 : p1;
    const winnerProfile = await harness.store.getRankedProfile(PERSONA_RANKED_IDS[winner]!, season);
    const loserProfile = await harness.store.getRankedProfile(PERSONA_RANKED_IDS[loser]!, season);
    expect(winnerProfile).toMatchObject({
      accountId: PERSONA_RANKED_IDS[winner],
      rating: 1516,
      peakRating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    expect(loserProfile).toMatchObject({
      accountId: PERSONA_RANKED_IDS[loser],
      rating: 1484,
      peakRating: 1500,
      games: 1,
      wins: 0,
      losses: 1,
    });
    const rankedMatches = await harness.store.listRankedMatches({ season });
    expect(rankedMatches).toHaveLength(1);
    expect(rankedMatches[0]).toMatchObject({
      matchId,
      accountP1: rankedP1,
      accountP2: rankedP2,
      winnerSeat: status.winner,
      winnerAccountId: status.winner === "p1" ? rankedP1 : rankedP2,
    });
    const history = await harness.store.listMatchHistory();
    expect(history.filter((row) => row.matchId === matchId)).toHaveLength(1);
    expect(history.find((row) => row.matchId === matchId)).toMatchObject({
      matchId,
      mode: "ranked",
      p1AccountId: null,
      p2AccountId: null,
      p1PersonaId: p1,
      p2PersonaId: p2,
      winnerAccountId: null,
    });

    // Re-applying the same match (duplicate finish/replay) changes nothing.
    const duplicate = await harness.store.recordRankedMatch({
      matchId,
      accountP1: rankedP1,
      accountP2: rankedP2,
      winnerSeat: status.winner,
      reason: status.reason,
      now: harness.clock.now(),
    });
    expect(duplicate.applied).toBe(false);
    expect(await harness.store.getRankedProfile(PERSONA_RANKED_IDS[winner]!, season)).toEqual(
      winnerProfile,
    );
    expect(await harness.store.getRankedProfile(PERSONA_RANKED_IDS[loser]!, season)).toEqual(
      loserProfile,
    );
    expect(await harness.store.listRankedMatches({ season })).toHaveLength(1);
  }, 30_000);

  it("resumes playing persona tables after a server restart", async () => {
    const clock = makeClock();
    const store = new TableStore({ personaNicks: TEST_NICKS, now: clock.now });
    const first = makeHarness({ clock, store, tables: 1, turnTimeScale: 0.01 });
    await advance(first, 0);
    const original = tableRooms(first)[0]!;
    expect(original).toBeTruthy();
    const code = original.record.code;
    const matchId = original.session!.matchId;
    const originalPersonas = [original.seats.p1!.personaId, original.seats.p2!.personaId];
    // Simulate the server going away mid-match.
    first.queue.close();

    const second = makeHarness({ clock, store, tables: 1, turnTimeScale: 0.01 });
    await advance(second, 0);
    const restored = second.manager.runtime.roomsByCode.get(code);
    expect(restored).toBeTruthy();
    expect(restored!.status).toBe("playing");
    expect(restored!.session!.matchId).toBe(matchId);
    expect(restored!.seats.p1!.personaId).toBe(originalPersonas[0]);
    expect(restored!.seats.p2!.personaId).toBe(originalPersonas[1]);
    expect(tableRooms(second)).toHaveLength(1);
    // Rehydration resumes the room; it does not start another table here.
    expect(secondaryLogs(second)).not.toContain("persona_table_started");

    const beforeSeq = restored!.session!.seq;
    await advance(second, 300);
    expect(restored!.session!.seq).toBeGreaterThan(beforeSeq);
  });

  it("keeps persona x persona off without migration 0016 and leaves the human queue working", async () => {
    const store = new TableStore({ personaNicks: TEST_NICKS, now: () => NOON });
    store.schemaReady = false;
    const harness = makeHarness({
      store,
      tables: 2,
      rankedMatches: true,
      waitMinMs: 0,
      waitMaxMs: 0,
    });
    await advance(harness, 0);
    expect(tableRooms(harness)).toHaveLength(0);
    expect(harness.logs.filter((entry) => entry.event === "persona_schema_missing")).toHaveLength(
      1,
    );

    // Two Casual humans still pair immediately (human queue untouched).
    const alice = new TestConnection("alice", "account-alice");
    const bob = new TestConnection("bob", "account-bob");
    await joinQueue(harness, alice, { name: "Alice", mode: "casual" });
    await joinQueue(harness, bob, { name: "Bob", mode: "casual" });
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "matched", seat: "p1" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "matched", seat: "p2" });
    const humanRoom = harness.manager.runtime.roomsByCode.get(
      queueMessages(alice).at(-1)!.roomCode!,
    )!;
    expect(humanRoom.seats.p1?.personaId).toBeUndefined();
    expect(humanRoom.seats.p2?.personaId).toBeUndefined();

    // A Ranked ticket never receives a persona while the migration is absent.
    const ranked = new TestConnection("ranked-human", "account-ranked");
    await joinQueue(harness, ranked, { name: "Ranked", mode: "ranked" });
    await advance(harness, 0);
    expect(harness.queue.pendingCount).toBe(1);
    expect(queueMessages(ranked).some((message) => message.state === "matched")).toBe(false);

    // Once the schema exists the waiting Ranked ticket can get a persona.
    store.schemaReady = true;
    await advance(harness, 10_000);
    const matched = queueMessages(ranked).find((message) => message.state === "matched");
    expect(matched).toMatchObject({ state: "matched", mode: "ranked", seat: "p1" });
    const rankedRoom = harness.manager.runtime.roomsByCode.get(matched!.roomCode!)!;
    expect(rankedRoom.record.mode).toBe("ranked");
    expect(rankedRoom.seats.p2?.personaId).toBeTruthy();
    harness.queue.close();
  });

  it("matches a human against a persona in Ranked only when enabled and applies points once", async () => {
    const harness = makeHarness({
      tables: 0,
      rankedMatches: true,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: 0.01,
    });
    const human = new TestConnection("human", "account-human");
    await joinQueue(harness, human, { name: "Human", mode: "ranked" });
    await advance(harness, 0);
    const matched = queueMessages(human).find((message) => message.state === "matched");
    expect(matched).toMatchObject({ state: "matched", mode: "ranked", seat: "p1" });
    expect(matched?.ratings?.p1).toBe(1500);
    expect(matched?.ratings?.p2).toBe(1500);
    const room = harness.manager.runtime.roomsByCode.get(matched!.roomCode!)!;
    const personaId = room.seats.p2!.personaId!;
    expect(room.record.mode).toBe("ranked");
    expect(room.record.seats.p1?.accountId).toBe("account-human");
    expect(room.record.seats.p2?.accountId).toBeUndefined();

    // The human concedes: the persona wins by the normal Ranked path.
    const seq = room.session!.seq;
    await harness.manager.handleMessage(human, {
      type: "intent",
      v: V,
      intentId: "human-concede",
      expectedSeq: seq,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    const season = seasonFor(harness.clock.now());
    expect(await harness.store.getRankedProfile("account-human", season)).toMatchObject({
      rating: 1484,
      games: 1,
      wins: 0,
      losses: 1,
    });
    expect(
      await harness.store.getRankedProfile(PERSONA_RANKED_IDS[personaId]!, season),
    ).toMatchObject({
      rating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    const history = await harness.store.listMatchHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      mode: "ranked",
      p1AccountId: "account-human",
      p2AccountId: null,
      p2PersonaId: personaId,
      winnerSeat: "p2",
      winnerAccountId: null,
    });
    // A duplicate finish is idempotent.
    const duplicate = await harness.store.recordRankedMatch({
      matchId: room.session!.matchId,
      accountP1: "account-human",
      accountP2: PERSONA_RANKED_IDS[personaId]!,
      winnerSeat: "p2",
      reason: "concede",
      now: harness.clock.now(),
    });
    expect(duplicate.applied).toBe(false);
    expect(await harness.store.getRankedProfile("account-human", season)).toMatchObject({
      rating: 1484,
      games: 1,
    });
    harness.queue.close();
  });
});

function secondaryLogs(harness: Harness): string[] {
  return harness.logs.map((entry) => entry.event);
}
