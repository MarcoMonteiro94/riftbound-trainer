import { describe, expect, it, vi } from "vitest";
import { applySideboard, deckListToConfig, getCardCatalog, type DeckList } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  resolveDeckChoice,
  type ClientMessage,
  type ServerMessage,
  type SeriesView,
} from "@/lib/sim/online";
import type { MatchReplay } from "@/lib/sim/replay/format";
import { PERSONAS } from "@/server/online/personas";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { RoomManagerOptions } from "@/server/online/room-types";

const V = 1 as const;
const TIMEOUT = 10_000_000;
const GRACE = 90_000;
const SIDEBOARD = 180_000;

class TestConnection implements RoomConnection {
  readonly messages: ServerMessage[] = [];
  accountId: string;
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

/** A clock that only moves when the test says so, running what became due. */
class FakeTimers {
  now = 1_000;
  private tasks: { at: number; callback: () => void; done: boolean }[] = [];

  readonly schedule = (callback: () => void, ms: number) => {
    const task = { at: this.now + ms, callback, done: false };
    this.tasks.push(task);
    return {
      cancel: () => {
        task.done = true;
      },
    };
  };

  async advance(manager: RoomManager, ms: number): Promise<void> {
    const until = this.now + ms;
    for (;;) {
      const next = this.tasks
        .filter((task) => !task.done && task.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      next.done = true;
      this.now = Math.max(this.now, next.at);
      next.callback();
      await manager.drain();
    }
    this.now = until;
  }
}

/** Keeps the replays, which the memory store does not. */
class ReplayStore extends MemoryOnlineStore {
  readonly replays = new Map<string, MatchReplay>();

  async recordMatchReplay(matchId: string, replay: MatchReplay): Promise<boolean> {
    this.replays.set(matchId, replay);
    return true;
  }
}

interface Decks {
  readonly p1: DeckList;
  readonly p2: DeckList;
  /** A p2 swap: `out` is in its Main Deck, `in` only in its sideboard. */
  readonly swap: { readonly out: string; readonly in: string };
}

let cachedDecks: Decks | undefined;
async function decks(): Promise<Decks> {
  if (cachedDecks !== undefined) return cachedDecks;
  const annie = (await resolveDeckChoice({ kind: "starter", id: "annie" })).list;
  const garen = (await resolveDeckChoice({ kind: "starter", id: "garen" })).list;
  const catalog = getCardCatalog();
  const used = new Set(
    [annie, garen].flatMap((list) => [list.champion, ...list.mainDeck.map(({ name }) => name)]),
  );
  const out = garen.mainDeck[0]!.name;
  for (const card of catalog) {
    if (used.has(card.name)) continue;
    const candidate: DeckList = { ...garen, sideboard: [{ name: card.name, count: 1 }] };
    const swapped = applySideboard(candidate, { swaps: [{ out, in: card.name }] });
    if (!swapped.ok) continue;
    try {
      deckListToConfig(swapped.list, catalog);
    } catch {
      continue;
    }
    cachedDecks = { p1: annie, p2: candidate, swap: { out, in: card.name } };
    return cachedDecks;
  }
  throw new Error("No sideboard card fits the starter deck");
}

interface Table {
  readonly manager: RoomManager;
  readonly store: ReplayStore;
  readonly timers: FakeTimers;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
  readonly code: string;
  readonly token1: string;
  readonly token2: string;
  readonly options: RoomManagerOptions;
}

function managerFor(store: ReplayStore, timers: FakeTimers, extra: RoomManagerOptions = {}) {
  const options: RoomManagerOptions = {
    store,
    now: () => timers.now,
    schedule: timers.schedule,
    actionTimeoutMs: TIMEOUT,
    disconnectGraceMs: GRACE,
    roomTtlMs: 24 * 60 * 60 * 1000,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    ...extra,
  };
  return { manager: new RoomManager(options), options };
}

function last<T extends ServerMessage["type"]>(
  connection: TestConnection,
  type: T,
): Extract<ServerMessage, { type: T }> | undefined {
  return connection.messages.findLast(
    (message): message is Extract<ServerMessage, { type: T }> => message.type === type,
  );
}

const view = (connection: TestConnection): SeriesView => last(connection, "series")!.series;

async function table({
  bestOf3 = true,
  extra = {},
  p2Deck,
}: { bestOf3?: boolean; extra?: RoomManagerOptions; p2Deck?: DeckList } = {}): Promise<Table> {
  const timers = new FakeTimers();
  const store = new ReplayStore({ now: () => timers.now });
  const { manager, options } = managerFor(store, timers, extra);
  const lists = await decks();
  const p1 = new TestConnection("p1");
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p1, {
    type: "hello",
    v: V,
    action: "create",
    name: "Alice",
    seed: 7,
    deck: { kind: "list", list: lists.p1 },
    ...(bestOf3 ? { bestOf: 3 as const } : {}),
  });
  const code = last(p1, "welcome")!.roomCode;
  await manager.handleMessage(p2, {
    type: "hello",
    v: V,
    action: "join",
    roomCode: code,
    name: "Bob",
    deck: { kind: "list", list: p2Deck ?? lists.p2 },
  });
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  return {
    manager,
    store,
    timers,
    p1,
    p2,
    code,
    token1: last(p1, "welcome")!.token!,
    token2: last(p2, "welcome")!.token!,
    options,
  };
}

const roomOf = (t: { manager: RoomManager; code: string }) => {
  const room = t.manager.runtime.roomsByCode.get(t.code);
  if (room === undefined) throw new Error("room is not in memory");
  return room;
};

async function send(t: Table, connection: TestConnection, message: ClientMessage) {
  await t.manager.handleMessage(connection, message);
  await t.manager.drain();
}

let intentCount = 0;
async function intent(t: Table, seat: Seat, body: Record<string, unknown>) {
  intentCount += 1;
  await send(t, t[seat], {
    type: "intent",
    v: V,
    intentId: `i-${intentCount}`,
    expectedSeq: roomOf(t).session!.seq,
    intent: { seat, ...body } as never,
  });
}

/** `loser` concedes the current game. */
const lose = (t: Table, loser: Seat) => intent(t, loser, { type: "concede" });

async function pickBattlefields(t: Table) {
  await intent(t, "p1", { type: "chooseBattlefield", index: 0 });
  await intent(t, "p2", { type: "chooseBattlefield", index: 0 });
}

async function ready(t: Table, seat: Seat, swaps: { out: string; in: string }[] = []) {
  await send(t, t[seat], { type: "seriesReady", v: V, game: view(t[seat]).game, swaps });
}

async function bothReady(t: Table) {
  await ready(t, "p1");
  await ready(t, "p2");
}

const matchOf = async (t: Table) => (await t.store.getMatch(roomOf(t).record.currentMatchId!))!;

describe("best of 3 rooms (#1487)", () => {
  it("leaves a single game exactly as before, even for a page that knows series", async () => {
    const t = await table({ bestOf3: false });
    await lose(t, "p2");
    expect(roomOf(t).record.series).toBeUndefined();
    expect(roomOf(t).status).toBe("finished");
    for (const connection of [t.p1, t.p2]) {
      expect(connection.messages.some((message) => message.type === "series")).toBe(false);
    }
    const match = await matchOf(t);
    expect(Object.keys(match.config).sort()).toEqual(["mode", "players", "seed", "setup"]);
    // A single game's replay is written right away, detached from the result.
    await vi.waitFor(() => expect(t.store.replays.size).toBe(1));
  });

  it("opens a best of 3 only for a page that can show it", async () => {
    const t = await table();
    const old = new TestConnection("old", { series: false });
    await send(t, old, { type: "hello", v: V, action: "create", bestOf: 3 });
    expect(last(old, "error")).toMatchObject({ code: "not_allowed" });
    await send(t, old, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: t.code,
      token: t.token2,
    });
    expect(last(old, "error")!.message).toBe("This room plays best of 3. Reload the page to join.");
    const practice = new TestConnection("practice");
    await send(t, practice, { type: "hello", v: V, action: "create", bestOf: 3, practice: true });
    expect(last(practice, "error")).toMatchObject({ code: "not_allowed" });
  });

  it("takes spectators only after the series, so nobody sees a swapped list", async () => {
    const t = await table();
    const watch = async () => {
      const watcher = new TestConnection("watcher");
      await send(t, watcher, { type: "hello", v: V, action: "spectate", roomCode: t.code });
      return watcher;
    };
    const early = await watch();
    expect(last(early, "error")).toMatchObject({ code: "not_allowed" });
    expect(last(early, "welcome")).toBeUndefined();
    await lose(t, "p2");
    expect(last(await watch(), "welcome")).toBeUndefined();
    expect(last(t.p1, "room")!.room.canSpectate).toBe(false);
    await bothReady(t);
    await lose(t, "p2");

    const after = await watch();
    expect(last(after, "welcome")!.role).toBe("spectator");
    expect(view(after)).toMatchObject({ phase: "over", winner: "p1" });
    expect(view(after).deck).toBeUndefined();
    // The next series closes the door again, for whoever is already in.
    await send(t, t.p1, { type: "rematch", v: V });
    await send(t, t.p2, { type: "rematch", v: V });
    expect(after.messages.filter((message) => message.type === "matchStart")).toHaveLength(0);
  });

  it("plays 2–0, keeping the room in play between the games", async () => {
    const t = await table();
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 1, wins: { p1: 0, p2: 0 } });
    await pickBattlefields(t);
    const first = await matchOf(t);
    await lose(t, "p2");
    expect(roomOf(t).status).toBe("playing");
    expect(view(t.p1)).toMatchObject({
      phase: "between",
      game: 2,
      wins: { p1: 1, p2: 0 },
      between: { sideboarding: true, chooser: "p2", deadlineAt: t.timers.now + SIDEBOARD },
    });
    // A rematch is for a finished series.
    await send(t, t.p1, { type: "rematch", v: V });
    expect(last(t.p1, "error")).toMatchObject({ code: "not_allowed" });

    await bothReady(t);
    const second = await matchOf(t);
    expect(second.id).not.toBe(first.id);
    expect(second.config.seed).not.toBe(first.config.seed);
    expect(second.config.turnOrderChooser).toBe("p2");
    expect(second.config.removedBattlefields).toEqual({
      p1: [first.config.players.p1.battlefields[0]],
      p2: [first.config.players.p2.battlefields[0]],
    });
    expect(roomOf(t).session!.state.setup!.options.p1).toHaveLength(2);
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 2 });

    await pickBattlefields(t);
    expect(roomOf(t).session!.state.setup!.coinWinner).toBe("p2");
    await lose(t, "p2");
    expect(roomOf(t).status).toBe("finished");
    expect(view(t.p2)).toMatchObject({
      phase: "over",
      winner: "p1",
      endedBy: "games",
      wins: { p1: 2, p2: 0 },
    });
  });

  it("plays 2–1 and records each game once, linked to the series", async () => {
    const t = await table();
    const matches: string[] = [];
    for (const loser of ["p2", "p1", "p1"] as const) {
      await pickBattlefields(t);
      matches.push(roomOf(t).record.currentMatchId!);
      await lose(t, loser);
      if (matches.length < 3) {
        // No replay while the series is on: it would show the swapped lists.
        expect(t.store.replays.size).toBe(0);
        await bothReady(t);
      }
    }
    expect(view(t.p1)).toMatchObject({ winner: "p2", wins: { p1: 1, p2: 2 } });
    const seriesId = view(t.p1).id;
    expect(matches.map((id) => t.store.seriesGameOf(id))).toEqual(
      matches.map((matchId, index) => ({ matchId, seriesId, game: index + 1 })),
    );
    for (const id of matches) expect(await t.store.getMatchHistory(id)).not.toBeNull();
    await t.manager.drain();
    expect([...t.store.replays.keys()].sort()).toEqual([...matches].sort());
    for (const replay of t.store.replays.values()) {
      expect(replay.deckLists.p2.sideboard).toBeUndefined();
    }
  });

  it("applies the swaps to the next game only, without telling the opponent", async () => {
    const t = await table();
    const { swap } = await decks();
    await lose(t, "p2");
    const before = t.p1.messages.length;
    await ready(t, "p2", [swap]);
    expect(view(t.p1).between!.ready).toEqual({ p1: false, p2: true });
    expect(view(t.p1).sideboardCount).toEqual({ p1: 0, p2: 1 });
    expect(view(t.p2).deck!.mainDeck.map(({ name }) => name)).toContain(swap.in);
    await ready(t, "p1");

    const second = await matchOf(t);
    expect(second.deckLists.p2.mainDeck.map(({ name }) => name)).toContain(swap.in);
    expect(second.deckLists.p1).toEqual((await decks()).p1);
    // Everything p1 was told, decks included, says nothing about the swap.
    const told = JSON.stringify(t.p1.messages.slice(before));
    expect(told).not.toContain(swap.in);
    expect(JSON.stringify(view(t.p1).deck)).not.toContain(swap.in);
  });

  it("stores nothing the opponent can read about game 2 before the series ends", async () => {
    const t = await table();
    const { swap } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    await ready(t, "p1");
    await pickBattlefields(t);
    const second = roomOf(t).record.currentMatchId!;
    await lose(t, "p1");
    await t.manager.drain();

    // The history row names the registered deck; the lists wait.
    const row = (await t.store.getMatchHistory(second))!;
    expect(JSON.stringify(row)).not.toContain(swap.in);
    expect(await t.store.getMatchHistoryDetails(second)).toBeNull();
    expect(t.store.replays.size).toBe(0);
    expect(JSON.stringify(t.p1.messages)).not.toContain(swap.in);

    await bothReady(t);
    await lose(t, "p2");
    await t.manager.drain();
    const details = await t.store.getMatchHistoryDetails(second);
    expect(JSON.stringify(details)).toContain(swap.in);
    expect(t.store.replays.size).toBe(3);
  });

  it("brings a new Chosen Champion to the next game and its record", async () => {
    const garen = (await decks()).p2;
    const champion = getCardCatalog().find(
      (card) =>
        card.name !== garen.champion &&
        applySideboard(
          { ...garen, sideboard: [{ name: card.name, count: 1 }] },
          { swaps: [{ out: garen.champion, in: card.name }], champion: card.name },
        ).ok,
    )!.name;
    const t = await table({ p2Deck: { ...garen, sideboard: [{ name: champion, count: 1 }] } });
    await lose(t, "p2");
    await send(t, t.p2, {
      type: "seriesReady",
      v: V,
      game: 2,
      swaps: [{ out: garen.champion, in: champion }],
      champion,
    });
    await ready(t, "p1");

    const match = await matchOf(t);
    expect(match.deckLists!.p2.champion).toBe(champion);
    expect(match.deckMeta!.p2!.champion).toBe(champion);
  });

  it.each([
    ["p1", "p2"],
    ["p2", "p1"],
  ] as const)("does not make %s wait long for %s once they left", async (stays, leaves) => {
    // Ready first, then the other one leaves; and the other way around.
    for (const readyFirst of [true, false]) {
      const t = await table();
      await lose(t, "p2");
      if (readyFirst) await ready(t, stays);
      await t.manager.handleDisconnect(t[leaves]);
      await t.manager.drain();
      if (!readyFirst) await ready(t, stays);
      expect(view(t[stays]).between!.deadlineAt).toBe(t.timers.now + 30_000);
      await t.timers.advance(t.manager, 30_000 - 1);
      expect(view(t[stays]).game).toBe(2);
      expect(view(t[stays]).phase).toBe("between");
      await t.timers.advance(t.manager, 1);
      expect(view(t[stays]).phase).toBe("game");
    }
  });

  it("gives the whole window back to whoever returns in time", async () => {
    const t = await table();
    await lose(t, "p2");
    const deadline = view(t.p1).between!.deadlineAt;
    await ready(t, "p1");
    await t.manager.handleDisconnect(t.p2);
    await t.manager.drain();
    expect(view(t.p1).between!.deadlineAt).toBeLessThan(deadline);

    await t.timers.advance(t.manager, 10_000);
    const back = new TestConnection("p2");
    await send(t, back, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: t.code,
      token: t.token2,
    });
    expect(view(t.p1).between!.deadlineAt).toBe(deadline);
    await t.timers.advance(t.manager, 60_000);
    expect(view(t.p1).phase).toBe("between");
  });

  it("refuses an impossible swap and a message for another game", async () => {
    const t = await table();
    await lose(t, "p2");
    await ready(t, "p2", [{ out: "Nothing", in: "Nothing" }]);
    expect(last(t.p2, "error")).toMatchObject({
      code: "invalid_deck",
      message: "Can't swap Nothing for itself: a sideboard exchange needs two cards.",
    });
    await send(t, t.p2, { type: "seriesReady", v: V, game: 3, swaps: [] });
    expect(last(t.p2, "error")).toMatchObject({ code: "not_allowed" });
    expect(view(t.p2).between!.ready.p2).toBe(false);
  });

  it("starts the next game at the deadline with the current deck of whoever said nothing", async () => {
    const t = await table();
    const { swap, p1 } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    const first = roomOf(t).record.currentMatchId;
    await t.timers.advance(t.manager, SIDEBOARD - 1);
    expect(roomOf(t).record.currentMatchId).toBe(first);
    await t.timers.advance(t.manager, 1);
    const second = await matchOf(t);
    expect(second.id).not.toBe(first);
    expect(second.deckLists.p1).toEqual(p1);
    expect(second.deckLists.p2.mainDeck.map(({ name }) => name)).toContain(swap.in);
  });

  it("starts a new series from the registered decks on a rematch", async () => {
    const t = await table();
    const { swap, p2 } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    await ready(t, "p1");
    await lose(t, "p2");
    const firstSeries = view(t.p1).id;
    const lastMatch = roomOf(t).record.currentMatchId;
    await send(t, t.p1, { type: "rematch", v: V });
    await send(t, t.p2, { type: "rematch", v: V });
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 1, wins: { p1: 0, p2: 0 } });
    expect(view(t.p1).id).not.toBe(firstSeries);
    const match = await matchOf(t);
    expect(match.rematchOf).toBe(lastMatch);
    expect(match.deckLists.p2).toEqual(p2);
    expect(match.config.removedBattlefields).toBeUndefined();
  });

  it("concedes the whole series during a game", async () => {
    const t = await table();
    await send(t, t.p2, { type: "seriesConcede", v: V });
    expect(view(t.p1)).toMatchObject({ phase: "over", winner: "p1", endedBy: "concede" });
    expect(roomOf(t).status).toBe("finished");
    expect((await matchOf(t)).result).toEqual({ winner: "p1", reason: "concede" });
  });

  it("concedes the whole series between games", async () => {
    const t = await table();
    await lose(t, "p2");
    await send(t, t.p1, { type: "seriesConcede", v: V });
    expect(view(t.p2)).toMatchObject({ phase: "over", winner: "p2", endedBy: "concede" });
    expect(roomOf(t).status).toBe("finished");
    await t.manager.drain();
    expect(t.store.replays.size).toBe(1);
    // Nothing starts later.
    const match = roomOf(t).record.currentMatchId;
    await t.timers.advance(t.manager, SIDEBOARD * 2);
    expect(roomOf(t).record.currentMatchId).toBe(match);
  });

  it("gives up the games of a player who dropped between games and did not come back", async () => {
    const t = await table();
    await lose(t, "p2");
    await t.manager.handleDisconnect(t.p2);
    await t.timers.advance(t.manager, GRACE * 1.5);
    // Nothing expires between games but the window itself.
    expect(view(t.p1).phase).toBe("between");
    await t.timers.advance(t.manager, SIDEBOARD - GRACE * 1.5);
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 2 });
    await t.timers.advance(t.manager, GRACE);
    expect(view(t.p1)).toMatchObject({ phase: "over", winner: "p1", wins: { p1: 2, p2: 0 } });
  });

  it("concedes only the game to a player who dropped during it", async () => {
    const t = await table();
    await t.manager.handleDisconnect(t.p2);
    await t.timers.advance(t.manager, GRACE);
    expect(view(t.p1)).toMatchObject({ phase: "between", wins: { p1: 1, p2: 0 } });
    const back = new TestConnection("p2");
    await send(t, back, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: t.code,
      token: t.token2,
    });
    expect(view(back)).toMatchObject({ phase: "between", game: 2 });
    expect(view(back).deck).toEqual((await decks()).p2);
  });

  describe("after a restart", () => {
    /** A new server over the same store, `ms` later. */
    function restart(t: Table, ms: number): Table {
      t.timers.now += ms;
      const timers = new FakeTimers();
      timers.now = t.timers.now;
      const { manager, options } = managerFor(t.store, timers);
      return { ...t, manager, options, timers };
    }

    const resume = async (t: Table, seat: Seat): Promise<TestConnection> => {
      const connection = new TestConnection(seat);
      await send(t, connection, {
        type: "hello",
        v: V,
        action: "resume",
        roomCode: t.code,
        token: seat === "p1" ? t.token1 : t.token2,
      });
      return connection;
    };

    it("keeps the score, the swaps already sent and the rest of the window", async () => {
      const t = await table();
      const { swap } = await decks();
      await lose(t, "p2");
      await ready(t, "p2", [swap]);
      const deadline = view(t.p1).between!.deadlineAt;

      const after = restart(t, 60_000);
      const p1 = await resume(after, "p1");
      expect(view(p1)).toMatchObject({ phase: "between", wins: { p1: 1, p2: 0 } });
      expect(view(p1).between).toMatchObject({
        deadlineAt: deadline,
        ready: { p1: false, p2: true },
      });
      expect(last(p1, "welcome")!.room.status).toBe("playing");
      await send(after, p1, { type: "seriesReady", v: V, game: 2, swaps: [] });
      expect((await matchOf(after)).deckLists.p2.mainDeck.map(({ name }) => name)).toContain(
        swap.in,
      );
    });

    it("resumes a game played with a sideboarded deck", async () => {
      const t = await table();
      const { swap, p2 } = await decks();
      await lose(t, "p2");
      await ready(t, "p2", [swap]);
      await ready(t, "p1");
      await pickBattlefields(t);
      const hash = roomOf(t).session!.stateHash();

      const after = restart(t, 1_000);
      const back = await resume(after, "p2");
      expect(roomOf(after).session!.stateHash()).toBe(hash);
      expect(view(back).deck!.mainDeck.map(({ name }) => name)).toContain(swap.in);
      // The room still holds the registered deck, for the next series.
      expect(roomOf(after).resolvedDecks.p2!.list).toEqual(p2);
    });

    it("does not start games for an empty table past its deadline, nor gets stuck", async () => {
      const t = await table();
      await lose(t, "p2");
      const match = roomOf(t).record.currentMatchId;

      const after = restart(t, SIDEBOARD * 3);
      const watcher = new TestConnection("watcher");
      await send(after, watcher, { type: "hello", v: V, action: "spectate", roomCode: t.code });
      await after.timers.advance(after.manager, SIDEBOARD * 10);
      expect(roomOf(after).record.currentMatchId).toBe(match);
      expect((await t.store.findRoomByCode(t.code))!.series!.state!.games).toHaveLength(1);

      // Coming back gets a fresh, short window, and then the game starts.
      const p1 = await resume(after, "p1");
      expect(view(p1).between!.deadlineAt).toBe(after.timers.now + 30_000);
      await after.timers.advance(after.manager, 30_000);
      expect(view(p1)).toMatchObject({ phase: "game", game: 2 });
      expect(roomOf(after).record.currentMatchId).not.toBe(match);
    });

    it("gives at least 30 s when the deadline passed while the room was away", async () => {
      const t = await table();
      await lose(t, "p2");
      const after = restart(t, SIDEBOARD * 2);
      const p1 = await resume(after, "p1");
      expect(view(p1).between!.deadlineAt).toBe(after.timers.now + 30_000);
      expect(view(p1).phase).toBe("between");
    });

    it("records a game that finished just before the series was saved", async () => {
      const t = await table();
      const playing = (await t.store.findRoomByCode(t.code))!;
      await lose(t, "p2");
      const finished = (await t.store.findRoomByCode(t.code))!;
      await t.store.updateRoom({ ...finished, series: playing.series });

      const after = restart(t, 1_000);
      const p1 = await resume(after, "p1");
      expect(view(p1)).toMatchObject({ phase: "between", wins: { p1: 1, p2: 0 } });
    });
  });

  it("counts a ranked series once, when it ends", async () => {
    const t = await table();
    roomOf(t).record = { ...roomOf(t).record, mode: "ranked" };
    await t.store.updateRoom(roomOf(t).record);
    await lose(t, "p2");
    expect(await t.store.listRankedMatches()).toHaveLength(0);
    expect(last(t.p1, "rankedResult")).toBeUndefined();
    await bothReady(t);
    await lose(t, "p2");
    const rated = await t.store.listRankedMatches();
    expect(rated).toHaveLength(1);
    expect(rated[0]).toMatchObject({
      matchId: roomOf(t).record.currentMatchId,
      winnerSeat: "p1",
    });
    expect(last(t.p1, "rankedResult")!.result!.profile.games).toBe(1);
  });

  it("has a persona ready itself between games, at a human pace", async () => {
    const t = await table({ extra: { persona: { enabled: true } } });
    const room = roomOf(t);
    const persona = PERSONAS[0]!;
    const seats = { ...room.seats, p2: { ...room.seats.p2!, personaId: persona.id } };
    room.seats = seats;
    room.record = { ...room.record, seats };
    await t.store.updateRoom(room.record);
    await lose(t, "p2");
    expect(view(t.p1).between!.ready).toEqual({ p1: false, p2: false });
    await t.timers.advance(t.manager, 60_000);
    expect(view(t.p1).between!.ready).toEqual({ p1: false, p2: true });
    await ready(t, "p1");
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 2 });
  });
});

const unready = (t: Table, seat: Seat, game = 2) =>
  send(t, t[seat], { type: "seriesUnready", v: V, game });

const rooms = (connection: TestConnection) =>
  connection.messages.flatMap((message) =>
    message.type === "welcome" || message.type === "room" ? [message.room] : [],
  );

/** A new socket on `seat`, as a reconnect makes. */
async function comeBack(t: Table, seat: Seat, series = true): Promise<TestConnection> {
  const connection = new TestConnection(seat, { series });
  await send(t, connection, {
    type: "hello",
    v: V,
    action: "resume",
    roomCode: t.code,
    token: seat === "p1" ? t.token1 : t.token2,
  });
  return connection;
}

describe("taking back ready (#1488)", () => {
  it("unmarks the seat and keeps what it sent, until the other one is ready", async () => {
    const t = await table();
    const { swap, p2 } = await decks();
    await lose(t, "p2");
    expect(view(t.p2).between!.canUnready).toBe(true);
    await ready(t, "p2", [swap]);
    await unready(t, "p2");
    expect(view(t.p1).between!.ready).toEqual({ p1: false, p2: false });
    expect(view(t.p2).deck!.mainDeck.map(({ name }) => name)).toContain(swap.in);
    expect(view(t.p2).previousDeck).toEqual(p2);

    await ready(t, "p1");
    expect(view(t.p1).phase).toBe("between");
    // "Change again": back to the registered list, sent anew.
    await ready(t, "p2");
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 2 });
    expect((await matchOf(t)).deckLists.p2).toEqual(p2);
  });

  it("starts with the last list sent if the window closes while unready", async () => {
    const t = await table();
    const { swap } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    await unready(t, "p2");
    await t.timers.advance(t.manager, SIDEBOARD);
    expect(view(t.p1).phase).toBe("game");
    expect((await matchOf(t)).deckLists.p2.mainDeck.map(({ name }) => name)).toContain(swap.in);
  });

  it("is refused once the next game started, or for another game", async () => {
    const t = await table();
    await lose(t, "p2");
    await ready(t, "p1");
    await unready(t, "p1", 3);
    expect(last(t.p1, "error")).toMatchObject({ code: "not_allowed", about: "series" });
    expect(view(t.p1).between!.ready.p1).toBe(true);
    await ready(t, "p2");
    const match = roomOf(t).record.currentMatchId;
    await unready(t, "p1");
    expect(last(t.p1, "error")).toMatchObject({
      code: "not_allowed",
      message: "The next game has already started",
      about: "series",
    });
    expect(view(t.p1)).toMatchObject({ phase: "game", game: 2 });
    expect(roomOf(t).record.currentMatchId).toBe(match);
  });

  it("gives the window back to a player who left, when the one waiting unreadies", async () => {
    const t = await table();
    await lose(t, "p2");
    const deadline = view(t.p1).between!.deadlineAt;
    await ready(t, "p1");
    await t.manager.handleDisconnect(t.p2);
    await t.manager.drain();
    expect(view(t.p1).between!.deadlineAt).toBe(t.timers.now + 30_000);
    await unready(t, "p1");
    expect(view(t.p1).between!.deadlineAt).toBe(deadline);
    await t.timers.advance(t.manager, 60_000);
    expect(view(t.p1).phase).toBe("between");
  });

  it("survives a restart of the server", async () => {
    const t = await table();
    const { swap } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    await unready(t, "p2");

    const timers = new FakeTimers();
    timers.now = t.timers.now;
    const after = { ...t, ...managerFor(t.store, timers), timers };
    const back = await comeBack(after, "p2");
    expect(view(back).between!.ready).toEqual({ p1: false, p2: false });
    expect(view(back).deck!.mainDeck.map(({ name }) => name)).toContain(swap.in);
  });

  it("tells the opponent only that the seat is not ready", async () => {
    const t = await table();
    const { swap } = await decks();
    await lose(t, "p2");
    await ready(t, "p2", [swap]);
    await unready(t, "p2");
    expect(view(t.p1).previousDeck).toBeUndefined();
    expect(JSON.stringify(t.p1.messages)).not.toContain(swap.in);
  });
});

describe("refusals of series requests (#1488)", () => {
  it("marks them, so the page can tell them from any other error", async () => {
    const t = await table();
    await send(t, t.p1, { type: "rematch", v: V });
    expect(last(t.p1, "error")).not.toHaveProperty("about");
    await lose(t, "p2");
    await ready(t, "p2", [{ out: "Nothing", in: "Nothing" }]);
    expect(last(t.p2, "error")).toMatchObject({ code: "invalid_deck", about: "series" });
    await send(t, t.p1, { type: "rematch", v: V });
    expect(last(t.p1, "error")).not.toHaveProperty("about");

    const stranger = new TestConnection("stranger");
    await send(t, stranger, { type: "seriesConcede", v: V });
    expect(last(stranger, "error")).toMatchObject({ code: "unauthorized", about: "series" });
  });

  it("marks them in a single game room too, and never for an old page", async () => {
    const t = await table({ bestOf3: false });
    await send(t, t.p1, { type: "seriesConcede", v: V });
    expect(last(t.p1, "error")).toMatchObject({ code: "not_allowed", about: "series" });
    const old = new TestConnection("old", { series: false });
    await send(t, old, { type: "seriesConcede", v: V });
    expect(last(old, "error")).not.toHaveProperty("about");
  });
});

describe("saying the room is best of 3 (#1488)", () => {
  it("says it in the lobby, during the series and after a reconnect", async () => {
    const t = await table();
    for (const connection of [t.p1, t.p2]) {
      expect(rooms(connection).length).toBeGreaterThan(1);
      for (const room of rooms(connection)) expect(room.bestOf).toBe(3);
    }
    await lose(t, "p2");
    expect(rooms(await comeBack(t, "p2")).at(-1)).toMatchObject({ bestOf: 3 });
  });

  it("never says it about a single game, nor to an old page", async () => {
    const single = await table({ bestOf3: false });
    for (const room of [...rooms(single.p1), ...rooms(single.p2)]) {
      expect(room).not.toHaveProperty("bestOf");
    }
    const t = await table();
    await lose(t, "p2");
    await bothReady(t);
    await lose(t, "p2");
    // After the series a page that predates it may watch, told nothing new.
    const old = new TestConnection("old", { series: false });
    await send(t, old, { type: "hello", v: V, action: "spectate", roomCode: t.code });
    expect(rooms(old).length).toBeGreaterThan(0);
    for (const room of rooms(old)) expect(room).not.toHaveProperty("bestOf");
    const watcher = new TestConnection("watcher");
    await send(t, watcher, { type: "hello", v: V, action: "spectate", roomCode: t.code });
    for (const room of rooms(watcher)) expect(room.bestOf).toBe(3);
  });
});

describe("who starts from game 2 on (Tournament Rules 407.3 and 407.4)", () => {
  async function gameTwo(extra: RoomManagerOptions = {}) {
    const t = await table({ extra });
    await lose(t, "p2");
    await bothReady(t);
    await pickBattlefields(t);
    expect(roomOf(t).session!.state.turn.phase).toBe("turnOrder");
    return t;
  }

  it("lets the loser choose after the battlefields, and tells the opponent at once", async () => {
    const t = await gameTwo();
    await intent(t, "p2", { type: "chooseTurnOrder", order: "second" });
    const state = last(t.p1, "state")!;
    expect(state.entry.intent).toMatchObject({ type: "chooseTurnOrder", seat: "p2" });
    expect(state.view.turn.firstPlayer).toBe("p1");
  });

  it("has the loser start when they say nothing until the clock runs out", async () => {
    const t = await gameTwo();
    await t.timers.advance(t.manager, TIMEOUT);
    expect(roomOf(t).session!.state.turn.firstPlayer).toBe("p2");
  });
});
