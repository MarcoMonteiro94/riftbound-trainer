import { describe, expect, it, vi } from "vitest";
import { MemoryOnlineStore, chooseTimeoutIntent, type ServerMessage } from "@/lib/sim/online";
import {
  DEFAULT_PERSONA_SETTINGS,
  PERSONAS,
  type Persona,
  type PersonaSettings,
} from "@/server/online/personas";
import type { PersonaActionSample } from "@/server/online/room-types";
import { TEST_NICKS } from "./persona-test-nicks";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = 1 as const;

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly accountId?: string;
  readonly messages: ServerMessage[] = [];
  readonly closed: { code?: number; reason?: string }[] = [];

  constructor(id: string, accountId: string | undefined = `test-${id}`) {
    this.id = id;
    if (accountId !== undefined) this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason });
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

function makeClock(start = 1_000): Clock {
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

function makeScheduler(clock: Clock) {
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
  return { schedules, schedule };
}

async function advance(
  clock: Clock,
  schedules: readonly Scheduled[],
  manager: RoomManager,
  ms: number,
): Promise<void> {
  const target = clock.now() + ms;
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
  }
  clock.set(target);
  await manager.drain();
}

interface Harness {
  readonly clock: Clock;
  readonly store: MemoryOnlineStore;
  readonly schedules: Scheduled[];
  readonly manager: RoomManager;
  readonly queue: QueueService;
  readonly samples: PersonaActionSample[];
  readonly logs: { readonly event: string; readonly fields: Record<string, unknown> }[];
}

function makeHarness(
  options: {
    readonly clock?: Clock;
    readonly store?: MemoryOnlineStore;
    readonly schedules?: Scheduled[];
    readonly persona?: Partial<PersonaSettings>;
    readonly personaCatalog?: readonly Persona[];
    readonly disconnectGraceMs?: number;
  } = {},
): Harness {
  const clock = options.clock ?? makeClock();
  const scheduler = makeScheduler(clock);
  const schedules = options.schedules ?? scheduler.schedules;
  const store =
    options.store ?? new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock.now });
  const samples: PersonaActionSample[] = [];
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const persona: PersonaSettings = {
    ...DEFAULT_PERSONA_SETTINGS,
    enabled: true,
    // No background persona x persona tables in the #1315 room suite.
    tables: 0,
    waitMinMs: 0,
    waitMaxMs: 0,
    turnTimeScale: 1,
    rematchRefuseRate: 0,
    ...options.persona,
  };
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule: scheduler.schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    persona,
    onPersonaAction: (sample) => samples.push(sample),
    ...(options.disconnectGraceMs === undefined
      ? {}
      : { disconnectGraceMs: options.disconnectGraceMs }),
    logger: {
      info: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      warn: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      error: (event, fields) => logs.push({ event, fields: fields ?? {} }),
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    schedule: scheduler.schedule,
    personaRandom: () => 0.5,
    ...(options.personaCatalog === undefined ? {} : { personaCatalog: options.personaCatalog }),
  });
  return { clock, store, schedules, manager, queue, samples, logs };
}

async function createPersonaMatch(
  harness: Harness,
  options: { readonly name?: string; readonly accountId?: string } = {},
) {
  const connection = new TestConnection("alice", options.accountId ?? "test-alice");
  await harness.manager.handleMessage(connection, {
    type: "queue",
    v: V,
    action: "join",
    name: options.name ?? "Alice",
    deck: { kind: "starter", id: "annie" },
    mode: "casual",
  });
  await advance(harness.clock, harness.schedules, harness.manager, 0);
  const matched = connection.messages.find(
    (message): message is Extract<ServerMessage, { type: "queue" }> =>
      message.type === "queue" && message.state === "matched",
  );
  if (matched === undefined || matched.roomCode === undefined || matched.token === undefined) {
    throw new Error("persona match was not created");
  }
  const room = harness.manager.runtime.roomsByCode.get(matched.roomCode)!;
  return { connection, matched, room, code: matched.roomCode, token: matched.token };
}

function queueMatchedCount(connection: TestConnection): number {
  return connection.messages.filter(
    (message) => message.type === "queue" && message.state === "matched",
  ).length;
}

describe("#1315 persona room behavior", () => {
  it("marks the seat internally, logs it, plays from its projection and keeps the UI clean", async () => {
    const harness = makeHarness();
    const { connection, room } = await createPersonaMatch(harness);
    const personaId = room.seats.p2?.personaId;
    expect(personaId).toBeTruthy();
    expect(room.record.seats.p2?.personaId).toBe(personaId);

    await advance(harness.clock, harness.schedules, harness.manager, 10_000);
    expect(room.session!.seq).toBeGreaterThan(0);
    expect(room.session!.lastIntent()?.seat).toBe("p2");
    expect(harness.samples.length).toBeGreaterThan(0);
    const sample = harness.samples[0]!;
    expect(sample.personaId).toBe(personaId);
    expect(sample.optionCount).toBeGreaterThan(0);
    expect(sample.blockMs).toBeGreaterThanOrEqual(0);
    expect(sample.delayMs).toBeGreaterThanOrEqual(0);

    // Presence exposes the persona seat as connected; no marker ever leaves the server.
    expect(harness.manager.runtime.presenceFor(room).seats.p2.connected).toBe(true);
    expect(JSON.stringify(harness.manager.runtime.roomView(room))).not.toContain("personaId");
    expect(JSON.stringify(connection.messages)).not.toContain("personaId");
    const logged = harness.logs.some(
      (entry) =>
        (entry.event === "persona_seat_assigned" || entry.event === "persona_match_started") &&
        entry.fields.roomCode === room.record.code &&
        entry.fields.personaId === personaId,
    );
    expect(logged, "persona assignment is logged internally").toBe(true);
  });

  it("records a finished persona match in match_history with the internal persona mark", async () => {
    const harness = makeHarness();
    const { connection, room } = await createPersonaMatch(harness);
    const personaId = room.seats.p2!.personaId!;
    await harness.manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: "alice-concede-persona",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    const rows = await harness.store.listMatchHistory();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      matchId: room.session!.matchId,
      p1AccountId: "test-alice",
      p2AccountId: null,
      p1PersonaId: null,
      p2PersonaId: personaId,
      winnerSeat: "p2",
      winnerAccountId: null,
    });
    expect(room.historyAvailable).toBe(true);
  });

  it("never arms a disconnect grace against the persona seat", async () => {
    const harness = makeHarness({ disconnectGraceMs: 1_000 });
    const { room } = await createPersonaMatch(harness);
    await advance(harness.clock, harness.schedules, harness.manager, 5_000);
    expect(room.status).toBe("playing");
    expect(room.session!.state.status.kind).not.toBe("finished");
    expect(room.session!.reconstructIntents().some((intent) => intent.type === "concede")).toBe(
      false,
    );
  });

  it("continues the same persona after a server restart (rehydration + resume)", async () => {
    const harness = makeHarness();
    const first = await createPersonaMatch(harness);
    expect(first.room.session!.seq).toBe(0);
    const personaId = first.room.seats.p2!.personaId;
    const roomRecord = await harness.store.findRoomByCode(first.code);
    expect(roomRecord?.seats.p2?.personaId).toBe(personaId);

    // A new manager over the same store simulates a server restart.
    const restarted = makeHarness({ clock: harness.clock, store: harness.store });
    const resume = new TestConnection("alice-resume", "test-alice");
    await restarted.manager.handleMessage(resume, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: first.code,
      token: first.token,
    });
    const welcome = resume.messages.find((message) => message.type === "welcome");
    expect(welcome).toMatchObject({ type: "welcome", role: "player", seat: "p1" });
    const reloaded = restarted.manager.runtime.roomsByCode.get(first.code)!;
    expect(reloaded.seats.p2?.personaId).toBe(personaId);
    expect(reloaded.session!.seq).toBe(0);

    await advance(restarted.clock, restarted.schedules, restarted.manager, 10_000);
    expect(reloaded.session!.seq).toBeGreaterThan(0);
    expect(reloaded.session!.lastIntent()?.seat).toBe("p2");
    expect(restarted.samples.some((sample) => sample.personaId === personaId)).toBe(true);
    expect(JSON.stringify(resume.messages)).not.toContain("personaId");
  });

  it("accepts a rematch request from the human and starts a fresh match with the same persona", async () => {
    const harness = makeHarness();
    const { connection, room } = await createPersonaMatch(harness);
    const oldMatchId = room.session!.matchId;
    const oldSeed = room.seed;
    const personaId = room.seats.p2!.personaId;

    await harness.manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: "concede-1",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    expect(room.session!.state.status).toMatchObject({ kind: "finished", winner: "p2" });

    await harness.manager.handleMessage(connection, { type: "rematch", v: V });
    expect(room.rematch).toMatchObject({ status: "waiting", votes: ["p1"] });
    await advance(harness.clock, harness.schedules, harness.manager, 5_000);

    expect(room.status).toBe("playing");
    expect(room.session!.matchId).not.toBe(oldMatchId);
    expect(room.seed).not.toBe(oldSeed);
    expect(room.seats.p2?.personaId).toBe(personaId);
    const newRecord = await harness.store.getMatch(room.session!.matchId);
    expect(newRecord?.rematchOf).toBe(oldMatchId);
    const starts = connection.messages.filter((message) => message.type === "matchStart");
    expect(starts).toHaveLength(2);
    const second = starts[1];
    expect(second?.type === "matchStart" && second.snapshot.matchId).toBe(room.session!.matchId);
    expect(JSON.stringify(connection.messages)).not.toContain("personaId");
  });

  it("starts a rematch under the persona's current nick (#1467)", async () => {
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS });
    const harness = makeHarness({ store });
    const { connection, room } = await createPersonaMatch(harness);
    await harness.manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: "concede-1",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    store.listPersonaNicks = async () => ({ [room.seats.p2!.personaId!]: "Renamed" });
    await harness.manager.handleMessage(connection, { type: "rematch", v: V });
    await advance(harness.clock, harness.schedules, harness.manager, 5_000);

    expect(room.status).toBe("playing");
    expect(room.seats.p2?.name).toBe("Renamed");
    expect(room.record.seats.p2?.name).toBe("Renamed");
  });

  it("declines a rematch by leaving the room and rejects a new request", async () => {
    const harness = makeHarness({ persona: { rematchRefuseRate: 1 } });
    const { connection, room, code } = await createPersonaMatch(harness);
    const oldMatchId = room.session!.matchId;
    await harness.manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: "concede-1",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    await harness.manager.handleMessage(connection, { type: "rematch", v: V });
    expect(room.rematch.votes).toEqual(["p1"]);
    await advance(harness.clock, harness.schedules, harness.manager, 5_000);
    expect(room.status).toBe("finished");
    expect(room.session!.matchId).toBe(oldMatchId);
    expect(room.rematch).toMatchObject({ status: "idle", votes: [] });
    expect(room.record.rematchVotes).toEqual([]);
    // The persona left: no internal marker, seat shown disconnected.
    expect(room.seats.p2?.personaId).toBeUndefined();
    expect(room.record.seats.p2?.personaId).toBeUndefined();
    expect(harness.manager.runtime.presenceFor(room).seats.p2.connected).toBe(false);
    expect(harness.manager.runtime.roomView(room).seats.p2?.connected).toBe(false);
    const stored = await harness.store.findRoomByCode(code);
    expect(stored?.seats.p2?.personaId).toBeUndefined();
    expect(stored?.rematchVotes).toEqual([]);
    expect(queueMatchedCount(connection)).toBe(1);

    // A new request now takes the opponent-left path and starts nothing.
    await harness.manager.handleMessage(connection, { type: "rematch", v: V });
    expect(connection.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Your opponent is not connected, so a rematch is not available",
    });
    expect(room.status).toBe("finished");
    expect(room.session!.matchId).toBe(oldMatchId);
    expect(queueMatchedCount(connection)).toBe(1);
    expect(connection.messages.filter((message) => message.type === "matchStart")).toHaveLength(1);
  });

  it("refuses a rematch and leaves when the persona already plays another room", async () => {
    const persona = PERSONAS[0]!;
    const harness = makeHarness({
      persona: { waitMinMs: 0, waitMaxMs: 0, rematchRefuseRate: 0, turnTimeScale: 0.01 },
      personaCatalog: [persona],
    });
    const {
      connection: alice,
      room: roomA,
      code: codeA,
    } = await createPersonaMatch(harness, {
      accountId: "account-a",
    });
    expect(roomA.seats.p2?.personaId).toBe(persona.id);
    await harness.manager.handleMessage(alice, {
      type: "intent",
      v: V,
      intentId: "alice-concede",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(roomA.status).toBe("finished");

    const bob = new TestConnection("bob", "account-b");
    await harness.manager.handleMessage(bob, {
      type: "queue",
      v: V,
      action: "join",
      name: "Bob",
      deck: { kind: "starter", id: "annie" },
      mode: "casual",
    });
    await advance(harness.clock, harness.schedules, harness.manager, 0);
    const matched = bob.messages.find(
      (message): message is Extract<ServerMessage, { type: "queue" }> =>
        message.type === "queue" && message.state === "matched",
    );
    expect(matched?.roomCode).toBeTruthy();
    const roomB = harness.manager.runtime.roomsByCode.get(matched!.roomCode!)!;
    expect(roomB.status).toBe("playing");
    expect(roomB.seats.p2?.personaId).toBe(persona.id);
    expect(matched!.roomCode).not.toBe(codeA);

    await harness.manager.handleMessage(alice, { type: "rematch", v: V });
    expect(roomA.rematch).toMatchObject({ status: "waiting", votes: ["p1"] });
    await advance(harness.clock, harness.schedules, harness.manager, 5_000);

    // The first room sees the decline: marker removed, votes cleared, seat disconnected.
    expect(roomA.status).toBe("finished");
    expect(roomA.rematch).toMatchObject({ status: "idle", votes: [] });
    expect(roomA.record.rematchVotes).toEqual([]);
    expect(roomA.seats.p2?.personaId).toBeUndefined();
    expect(roomA.record.seats.p2?.personaId).toBeUndefined();
    expect(harness.manager.runtime.presenceFor(roomA).seats.p2.connected).toBe(false);
    expect(harness.manager.runtime.roomView(roomA).seats.p2?.connected).toBe(false);
    expect(
      harness.logs.some(
        (entry) =>
          entry.event === "persona_rematch_declined" &&
          entry.fields.roomCode === codeA &&
          entry.fields.reason === "playing_elsewhere",
      ),
    ).toBe(true);
    // The other room keeps the persona playing.
    expect(roomB.status).toBe("playing");
    expect(roomB.seats.p2?.personaId).toBe(persona.id);

    await harness.manager.handleMessage(alice, { type: "rematch", v: V });
    expect(alice.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Your opponent is not connected, so a rematch is not available",
    });
  });

  it("retries once on an engine-rejected intent, then takes a safe move and logs it", async () => {
    const harness = makeHarness({ persona: { turnTimeScale: 0.01 } });
    const { connection, room } = await createPersonaMatch(harness);
    const session = room.session!;
    const safeIntent = chooseTimeoutIntent(session.state, "p2", session.defs);
    expect(safeIntent).not.toBeNull();
    const original = session.apply.bind(session);
    let remainingRejections = 2;
    const spy = vi.spyOn(session, "apply").mockImplementation((seat, envelope) => {
      if (remainingRejections > 0) {
        remainingRejections -= 1;
        return { ok: false, code: "invalid_intent", message: "Invalid intent", seq: session.seq };
      }
      return original(seat, envelope);
    });
    const appended: unknown[] = [];
    const originalAppend = harness.store.appendIntent.bind(harness.store);
    const appendSpy = vi
      .spyOn(harness.store, "appendIntent")
      .mockImplementation(async (...args) => {
        appended.push(args[2]);
        return originalAppend(...args);
      });

    await advance(harness.clock, harness.schedules, harness.manager, 1_000);

    const rejections = harness.logs.filter((entry) => entry.event === "persona_intent_rejected");
    expect(rejections.map((entry) => entry.fields.attempt)).toEqual([1, 2]);
    const safeLog = harness.logs.find((entry) => entry.event === "persona_safe_move");
    expect(safeLog, "safe fallback is logged").toBeTruthy();
    expect(safeLog!.fields.intentType).toBe(safeIntent!.type);

    expect(appended).toHaveLength(1);
    expect(appended[0]).toMatchObject(safeIntent!);
    expect(room.session!.seq).toBe(1);
    expect(room.session!.reconstructIntents()[0]).toMatchObject(safeIntent!);
    expect(
      connection.messages.some((message) => message.type === "state" && message.seq === 1),
    ).toBe(true);
    spy.mockRestore();
    appendSpy.mockRestore();
  });

  it("lets a spectator watch the persona match and lets the human leave", async () => {
    const harness = makeHarness();
    const { connection, room, code } = await createPersonaMatch(harness);
    const spectator = new TestConnection("watcher", "test-watcher");
    await harness.manager.handleMessage(spectator, {
      type: "hello",
      v: V,
      action: "spectate",
      roomCode: code,
    });
    expect(spectator.messages[0]).toMatchObject({ type: "welcome", role: "spectator" });
    await advance(harness.clock, harness.schedules, harness.manager, 10_000);
    expect(room.session!.seq).toBeGreaterThan(0);
    expect(
      spectator.messages.some(
        (message) => message.type === "state" && (message as { seq?: number }).seq! >= 1,
      ),
    ).toBe(true);
    expect(JSON.stringify(spectator.messages)).not.toContain("personaId");

    // Como entre pessoas (#1360): a sala fica e a carência corre para quem saiu.
    await harness.manager.handleMessage(connection, { type: "leave", v: V });
    expect(harness.manager.runtime.roomsByCode.get(code)).toBe(room);
    expect(harness.manager.runtime.roomView(room)).toMatchObject({ status: "playing" });
    expect(harness.manager.runtime.clocks(room).disconnectDeadlineAt.p1).toBeDefined();
  });

  it("recognizes a lost projected match and concedes through the normal intent path", async () => {
    const harness = makeHarness();
    const { room } = await createPersonaMatch(harness);
    const session = room.session!;
    // Unit-level guard: the persona intent chooser picks concede on a lost projection.
    const { buildPersonaInput, choosePersonaIntent, findPersona } =
      await import("@/server/online/personas");
    const persona = {
      ...findPersona(room.seats.p2!.personaId!)!,
      surrenderChance: 1,
    };
    const state = session.state;
    const baseView = session.snapshotFor("p2").view;
    const lostView = {
      ...baseView,
      status: { kind: "playing" as const },
      turn: { ...baseView.turn, turnPlayer: "p2" as const },
      players: {
        ...baseView.players,
        p1: { ...baseView.players.p1, points: 7 },
        p2: { ...baseView.players.p2, points: 3 },
      },
    };
    const input = {
      ...buildPersonaInput(state, "p2", session.defs, persona, { matchId: session.matchId }),
      view: lostView,
    };
    expect(choosePersonaIntent(input, persona, session.matchId)).toEqual({
      type: "concede",
      seat: "p2",
    });
  });
});
