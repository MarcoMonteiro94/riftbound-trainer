/** Fila em melhor de 3 (#1487): formato no ticket e a chave do Ranked. */

import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  parseClientMessage,
  type ClientMessage,
  type DeckChoice,
  type ServerMessage,
} from "@/lib/sim/online";
import { loadOnlineConfig } from "@/server/online/config";
import { Matchmaker } from "@/server/online/matchmaker";
import type { PersonaSettings } from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { applyIntentEnvelope } from "@/server/online/room-match";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { TEST_NICKS } from "./persona-test-nicks";

const V = 1 as const;
const ANNIE: DeckChoice = { kind: "starter", id: "annie" };
const GAREN: DeckChoice = { kind: "starter", id: "garen" };

class TestConnection implements RoomConnection {
  readonly messages: ServerMessage[] = [];
  readonly accountId: string;
  series?: boolean;

  constructor(
    readonly id: string,
    { series = true }: { series?: boolean } = {},
  ) {
    this.accountId = `account-${id}`;
    if (series) this.series = true;
  }

  send(message: ServerMessage): void {
    this.messages.push(structuredClone(message));
  }

  close(): void {}
}

interface Setup {
  readonly rankedBestOf3?: boolean;
  readonly persona?: Partial<PersonaSettings>;
  readonly store?: MemoryOnlineStore;
}

function setup(options: Setup = {}) {
  let now = 1_000;
  const tasks: { at: number; callback: () => void; done: boolean }[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const task = { at: now + Math.max(0, ms), callback, done: false };
    tasks.push(task);
    return {
      cancel: () => {
        task.done = true;
      },
    };
  };
  const clock = () => now;
  const store = options.store ?? new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock });
  const manager = new RoomManager({
    store,
    now: clock,
    schedule,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    actionTimeoutMs: 10_000_000,
    ...(options.rankedBestOf3 === undefined ? {} : { rankedBestOf3: options.rankedBestOf3 }),
    persona: {
      enabled: false,
      tables: 0,
      waitMinMs: 20_000,
      waitMaxMs: 20_000,
      ...options.persona,
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock,
    schedule,
    personaRandom: () => 0.5,
  });
  const settle = async (): Promise<void> => {
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
  };
  const advance = async (ms: number): Promise<void> => {
    const until = now + ms;
    for (;;) {
      const next = tasks
        .filter((task) => !task.done && task.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      next.done = true;
      now = Math.max(now, next.at);
      next.callback();
      await settle();
    }
    now = until;
    await settle();
  };
  return { manager, queue, store, advance };
}

type Fixture = ReturnType<typeof setup>;

type JoinFields = Partial<Omit<Extract<ClientMessage, { type: "queue" }>, "type" | "v" | "action">>;

async function join(f: Fixture, connection: TestConnection, extra: JoinFields = {}) {
  await f.manager.handleMessage(connection, {
    type: "queue",
    v: V,
    action: "join",
    deck: ANNIE,
    name: connection.id,
    ...extra,
  });
}

const queueState = (connection: TestConnection) =>
  connection.messages.findLast(
    (message): message is Extract<ServerMessage, { type: "queue" }> => message.type === "queue",
  );

const errorText = (connection: TestConnection) =>
  connection.messages.findLast(
    (message): message is Extract<ServerMessage, { type: "error" }> => message.type === "error",
  )?.message;

function roomOf(f: Fixture, connection: TestConnection) {
  const code = queueState(connection)?.roomCode;
  return code === undefined ? undefined : f.manager.runtime.roomsByCode.get(code);
}

describe("#1487 queue format", () => {
  it("accepts only bestOf 3 on the ticket", () => {
    const message = { type: "queue", v: V, action: "join", bestOf: 3 };
    expect(parseClientMessage(JSON.stringify(message))).toMatchObject({ ok: true });
    expect(parseClientMessage(JSON.stringify({ ...message, bestOf: 1 }))).toMatchObject({
      ok: false,
    });
  });

  it("pairs only tickets of the same format", async () => {
    const f = setup();
    const single = new TestConnection("single");
    const first = new TestConnection("first");
    const second = new TestConnection("second");
    await join(f, single);
    await join(f, first, { bestOf: 3 });
    expect(queueState(single)).toMatchObject({ state: "waiting" });
    expect(queueState(first)).toMatchObject({ state: "waiting", position: 1 });

    await join(f, second, { bestOf: 3, deck: GAREN });
    expect(queueState(first)).toMatchObject({ state: "matched" });
    expect(queueState(second)).toMatchObject({ state: "matched" });
    expect(queueState(single)).toMatchObject({ state: "waiting" });
    expect(roomOf(f, first)?.record.series?.state?.games).toHaveLength(1);
    expect(first.messages.some((message) => message.type === "series")).toBe(true);
  });

  it.each(["casual", "ranked"] as const)(
    "keeps a %s single game as before for pages that predate series",
    async (mode) => {
      const f = setup();
      const a = new TestConnection("a", { series: false });
      const b = new TestConnection("b", { series: false });
      await join(f, a, { mode });
      await join(f, b, { mode, deck: GAREN });
      const room = roomOf(f, a)!;
      expect(queueState(a)).toMatchObject({ state: "matched", mode });
      expect(room.record).not.toHaveProperty("series");
      const match = await f.store.getMatch(room.record.currentMatchId!);
      expect(Object.keys(match!.config).sort()).toEqual(["mode", "players", "seed", "setup"]);

      await f.manager.handleMessage(a, {
        type: "intent",
        v: V,
        intentId: "concede",
        expectedSeq: 0,
        intent: { type: "concede", seat: "p1" },
      });
      expect(room.status).toBe("finished");
      for (const connection of [a, b]) {
        await f.manager.handleMessage(connection, { type: "rematch", v: V });
        expect(connection.messages.some((message) => message.type === "series")).toBe(false);
      }
      expect(room.status).toBe("playing");
      expect(room.record).not.toHaveProperty("series");
    },
  );

  it("keeps a single game as before when the ticket has no format", async () => {
    const f = setup();
    const old = new TestConnection("old", { series: false });
    const other = new TestConnection("other");
    await join(f, old);
    await join(f, other, { deck: GAREN });
    expect(queueState(old)).toMatchObject({ state: "matched" });
    expect(roomOf(f, old)?.record.series).toBeUndefined();
    expect(old.messages.some((message) => message.type === "series")).toBe(false);
  });

  it("asks a page that cannot show a series to reload", async () => {
    const f = setup();
    const old = new TestConnection("old", { series: false });
    await join(f, old, { bestOf: 3 });
    expect(errorText(old)).toBe("Reload the page to play best of 3");
    expect(f.queue.pendingCount).toBe(0);
  });

  it("does not let a waiting ticket change its format", async () => {
    const f = setup();
    const player = new TestConnection("player");
    await join(f, player);
    await join(f, player, { bestOf: 3 });
    expect(errorText(player)).toBe("Leave the current queue before changing the format");
  });

  it("does not schedule a ranked pair across formats", async () => {
    const matchmaker = new Matchmaker({ now: () => 0 });
    const ticket = (playerId: string, rating: number, bestOf?: 3) =>
      matchmaker.enqueue({
        playerId,
        accountId: playerId,
        deck: ANNIE,
        mode: "ranked",
        rating,
        ...(bestOf === undefined ? {} : { bestOf }),
      });
    await ticket("a", 1500);
    await ticket("b", 1800, 3);
    expect(matchmaker.nextPairAt(0)).toBeNull();
  });
});

describe("#1487 Ranked best of 3 switch", () => {
  it("is off unless ONLINE_RANKED_BO3 is set", () => {
    expect(loadOnlineConfig({}).rankedBestOf3).toBe(false);
    expect(loadOnlineConfig({ ONLINE_RANKED_BO3: "0" }).rankedBestOf3).toBe(false);
    expect(loadOnlineConfig({ ONLINE_RANKED_BO3: "1" }).rankedBestOf3).toBe(true);
  });

  it("leaves Ranked as a single game when off", async () => {
    const f = setup();
    const a = new TestConnection("a", { series: false });
    const b = new TestConnection("b", { series: false });
    await join(f, a, { mode: "ranked" });
    await join(f, b, { mode: "ranked", deck: GAREN });
    expect(queueState(a)).toMatchObject({ state: "matched", mode: "ranked" });
    expect(roomOf(f, a)?.record.series).toBeUndefined();
  });

  it("makes every Ranked ticket a series when on", async () => {
    const f = setup({ rankedBestOf3: true });
    const a = new TestConnection("a");
    const b = new TestConnection("b");
    await join(f, a, { mode: "ranked" });
    await join(f, b, { mode: "ranked", bestOf: 3, deck: GAREN });
    expect(queueState(a)).toMatchObject({ state: "matched" });
    expect(roomOf(f, a)?.record.series?.state?.games).toHaveLength(1);
  });

  it("refuses Ranked from an old page when on, and leaves Casual alone", async () => {
    const f = setup({ rankedBestOf3: true });
    const old = new TestConnection("old", { series: false });
    await join(f, old, { mode: "ranked" });
    expect(errorText(old)).toBe("Reload the page to play Ranked");
    await join(f, old);
    expect(queueState(old)).toMatchObject({ state: "waiting", mode: "casual" });
  });

  it("does not rematch a single-game Ranked room from before the switch", async () => {
    const before = setup();
    const a = new TestConnection("a");
    const b = new TestConnection("b");
    await join(before, a, { mode: "ranked" });
    await join(before, b, { mode: "ranked", deck: GAREN });
    const matched = [a, b].map((connection) => queueState(connection)!);
    await before.manager.handleMessage(a, {
      type: "intent",
      v: V,
      intentId: "concede-a",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(roomOf(before, a)?.status).toBe("finished");

    const after = setup({ rankedBestOf3: true, store: before.store as MemoryOnlineStore });
    const back = [new TestConnection("a"), new TestConnection("b")] as const;
    for (const [index, connection] of back.entries()) {
      await after.manager.handleMessage(connection, {
        type: "hello",
        v: V,
        action: "resume",
        roomCode: matched[index]!.roomCode!,
        token: matched[index]!.token!,
      });
    }
    await after.manager.handleMessage(back[0], { type: "rematch", v: V });
    expect(errorText(back[0])).toBe("Ranked is best of 3 now. Queue again to play.");
  });
});

describe("#1487 abandoned Ranked series", () => {
  async function concede(f: Fixture, connection: TestConnection, seat: "p1" | "p2") {
    const code = queueState(connection)!.roomCode!;
    await f.manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: `concede-${seat}`,
      expectedSeq: f.manager.runtime.roomsByCode.get(code)!.session!.seq,
      intent: { type: "concede", seat },
    });
  }

  it("keeps the games played and counts the series for whoever was ahead", async () => {
    const f = setup({ rankedBestOf3: true });
    const a = new TestConnection("a");
    const b = new TestConnection("b");
    await join(f, a, { mode: "ranked" });
    await join(f, b, { mode: "ranked", deck: GAREN });
    const { roomCode, token } = queueState(a)!;
    const matchId = roomOf(f, a)!.record.currentMatchId!;
    await concede(f, b, "p2");
    expect(await f.store.getRankedMatch(matchId)).toBeNull();
    expect(await f.store.getMatchHistoryDetails(matchId)).toBeNull();

    await f.manager.handleDisconnect(a);
    await f.manager.handleDisconnect(b);
    await f.advance(60_000);
    // Coming back too late does not throw the series away before the sweep.
    const late = new TestConnection("a");
    await f.manager.handleMessage(late, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: roomCode!,
      token: token!,
    });
    expect(errorText(late)).toBeDefined();
    await f.manager.runtime.sweepExpired();

    expect(await f.store.getRankedMatch(matchId)).toMatchObject({ winnerSeat: "p1" });
    expect(await f.store.getMatchHistoryDetails(matchId)).not.toBeNull();
    expect(await f.store.findRoomByCode(roomCode!)).toBeNull();
    expect(await f.store.listExpiredSeriesRooms(Number.MAX_SAFE_INTEGER)).toEqual([]);
  });
});

describe("#1487 a persona waiting between games", () => {
  async function betweenGames() {
    const f = setup({ persona: { enabled: true, maxConcurrentMatches: 3 } });
    const person = new TestConnection("person");
    await join(f, person, { bestOf: 3 });
    await f.advance(20_000);
    const room = roomOf(f, person)!;
    await f.manager.handleMessage(person, {
      type: "intent",
      v: V,
      intentId: "concede",
      expectedSeq: room.session!.seq,
      intent: { type: "concede", seat: "p1" },
    });
    return { f, person, room };
  }
  const games = (room: ReturnType<typeof roomOf>) => room!.record.series!.state!.games.length;

  it("counts as present: a person still choosing keeps the whole window", async () => {
    const { f, room } = await betweenGames();
    await f.advance(60_000);
    expect(room.record.series!.state!.between).toMatchObject({ ready: { p2: true } });
    expect(room.record.series!.state!.between).not.toHaveProperty("hurryAt");
    expect(games(room)).toBe(1);
  });

  it("does not wait more than 30 s for a person who left", async () => {
    const { f, person, room } = await betweenGames();
    await f.advance(15_000);
    expect(room.record.series!.state!.between).toMatchObject({ ready: { p2: true } });
    await f.manager.handleDisconnect(person);
    await f.manager.drain();
    await f.advance(30_000);
    expect(games(room)).toBe(2);
  });
});

describe("#1487 personas in a best of 3", () => {
  const PEOPLE: Partial<PersonaSettings> = { enabled: true, maxConcurrentMatches: 3 };

  it.each(["casual", "ranked"] as const)(
    "joins a person searching for a %s series",
    async (mode) => {
      const f = setup({ persona: { ...PEOPLE, rankedMatches: true } });
      const person = new TestConnection("person");
      await join(f, person, { mode, bestOf: 3 });
      await f.advance(20_000);
      const room = roomOf(f, person);
      expect(room?.seats.p2?.personaId).toBeTruthy();
      expect(room?.record.series?.state?.games).toHaveLength(1);
      // The sideboard count is public, so a persona brings one like a person does.
      expect(room?.resolvedDecks.p2?.list.sideboard?.length).toBeGreaterThan(0);
    },
  );

  it("leaves a persona's single game without a sideboard, as before", async () => {
    const f = setup({ persona: PEOPLE });
    const person = new TestConnection("person");
    await join(f, person);
    await f.advance(20_000);
    expect(roomOf(f, person)?.resolvedDecks.p2?.list).not.toHaveProperty("sideboard");
  });

  it("keeps persona tables as single games", async () => {
    const f = setup({ rankedBestOf3: true, persona: { enabled: true, tables: 2 } });
    await f.advance(1_000);
    const rooms = [...f.manager.runtime.roomsByCode.values()];
    expect(rooms.length).toBeGreaterThan(0);
    for (const room of rooms) expect(room.record.series).toBeUndefined();
  });
});

describe("the format in the queue (#1488)", () => {
  it("says a ticket and its match are best of 3, and nothing about a single game", async () => {
    const f = setup();
    const single = new TestConnection("single");
    const first = new TestConnection("first");
    const second = new TestConnection("second");
    await join(f, single);
    await join(f, first, { bestOf: 3 });
    expect(queueState(single)).not.toHaveProperty("bestOf");
    expect(queueState(first)).toMatchObject({ state: "waiting", bestOf: 3 });

    await join(f, second, { bestOf: 3, deck: GAREN });
    for (const connection of [first, second]) {
      expect(queueState(connection)).toMatchObject({ state: "matched", bestOf: 3 });
    }
  });

  it("tells a series page that Ranked made its ticket a series", async () => {
    const f = setup({ rankedBestOf3: true });
    const person = new TestConnection("person");
    await join(f, person, { mode: "ranked" });
    expect(queueState(person)).toMatchObject({ state: "waiting", bestOf: 3 });
  });

  it("says it when a persona takes the seat", async () => {
    const f = setup({ persona: { enabled: true, maxConcurrentMatches: 3 } });
    const person = new TestConnection("person");
    await join(f, person, { bestOf: 3 });
    await f.advance(20_000);
    expect(queueState(person)).toMatchObject({ state: "matched", bestOf: 3 });
  });
});

describe("a persona that lost a game of the series (#1488)", () => {
  it("chooses who starts the next one, like any player", async () => {
    const f = setup({ persona: { enabled: true, maxConcurrentMatches: 3 } });
    const person = new TestConnection("person");
    await join(f, person, { bestOf: 3 });
    await f.advance(20_000);
    const room = roomOf(f, person)!;
    await f.manager.runtime.enqueueRoom(room, async () => {
      await applyIntentEnvelope(f.manager.runtime, room, "p2", {
        intentId: "persona-concedes",
        expectedSeq: room.session!.seq,
        intent: { type: "concede", seat: "p2" },
      });
    });
    await f.manager.handleMessage(person, { type: "seriesReady", v: V, game: 2, swaps: [] });
    await f.advance(30_000);
    expect(room.record.series!.state!.games).toHaveLength(2);
    await f.manager.handleMessage(person, {
      type: "intent",
      v: V,
      intentId: "battlefield",
      expectedSeq: room.session!.seq,
      intent: { type: "chooseBattlefield", seat: "p1", index: 0 },
    });
    // Only the chooser may answer the turn order; the mulligan comes after it.
    await f.advance(60_000);
    expect(room.session!.state.turn.phase).toBe("mulligan");
    const { log } = room.session!.snapshotFor("p1", {
      clocks: f.manager.runtime.clocks(room),
      presence: f.manager.runtime.presenceFor(room),
      rematch: { status: "idle", votes: [] },
      practice: false,
      mode: "casual",
    });
    expect(log.map(({ intent }) => `${intent.type}:${intent.seat}`)).toContain(
      "chooseTurnOrder:p2",
    );
  });
});
