/**
 * Estado da série no cliente (#1488): o controller remoto ligado a um servidor de
 * salas de verdade, recriado a cada `welcome`/`matchStart` como a página faz.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRemoteMatchController, type RemoteMatchController } from "@/lib/sim/client";
import { seriesTimeLeft } from "@/lib/sim/client/online/series-state";
import { changesOf, draftFrom } from "@/lib/sim/client/sideboard-draft";
import { applySideboard, getCardCatalog, type DeckList } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  parseServerMessage,
  resolveDeckChoice,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;
const WINDOW = 180_000;
/** O relógio do navegador não é o do servidor. */
const CLIENT_SKEW = 7_000_000;

/** Um relógio que só anda quando o teste manda, rodando o que venceu. */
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
}

/** Uma aba: o socket dos dois lados e o controller que a página manteria. */
class Page implements OnlineConnection {
  status: ConnectionStatus = "connected";
  controller: RemoteMatchController | null = null;
  seat: Seat | null = null;
  token = "";
  roomCode = "";
  private server: RoomConnection;
  private inFlight: Promise<void>[] = [];
  private sockets = 0;

  constructor(
    private readonly manager: RoomManager,
    private readonly name: string,
  ) {
    this.server = this.socket();
  }

  private socket(): RoomConnection {
    this.sockets += 1;
    const socket: RoomConnection = {
      id: `${this.name}-${this.sockets}`,
      accountId: `account-${this.name}`,
      series: true,
      send: (message) => {
        if (socket === this.server) this.receive(structuredClone(message));
      },
      close: () => {},
    };
    return socket;
  }

  private receive(raw: ServerMessage): void {
    // Como no navegador: o que o parser recusa não chega.
    const parsed = parseServerMessage(JSON.stringify(raw));
    if (!parsed.ok) throw new Error(`unreadable ${raw.type}: ${JSON.stringify(parsed)}`);
    const message = parsed.message;
    if (message.type === "welcome") {
      this.seat = message.seat ?? null;
      this.roomCode = message.roomCode;
      if (message.token !== undefined) this.token = message.token;
    }
    if (message.type === "welcome" || message.type === "matchStart") {
      if (message.snapshot === undefined || this.seat === null) return;
      this.controller = createRemoteMatchController({
        connection: this,
        roomCode: this.roomCode,
        seat: this.seat,
        initial: message.snapshot,
      });
      return;
    }
    this.controller?.applyServerMessage(message);
  }

  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.inFlight.push(this.manager.handleMessage(this.server, message));
    return true;
  }

  async settle(): Promise<void> {
    await Promise.all(this.inFlight.splice(0));
    await this.manager.drain();
  }

  async drop(): Promise<void> {
    this.status = "reconnecting";
    this.controller?.connectionLost();
    await this.manager.handleDisconnect(this.server);
    await this.manager.drain();
  }

  async resume(): Promise<void> {
    this.status = "connected";
    this.server = this.socket();
    this.controller = null;
    this.send({
      type: "hello",
      v: V,
      action: "resume",
      roomCode: this.roomCode,
      token: this.token,
    });
    await this.settle();
  }

  close(): void {
    this.status = "closed";
  }

  dispose(): void {
    this.status = "closed";
  }

  get series() {
    return this.controller?.getSeries() ?? null;
  }
}

async function lists(): Promise<{ p1: DeckList; p2: DeckList; out: string; in: string }> {
  const annie = (await resolveDeckChoice({ kind: "starter", id: "annie" })).list;
  const garen = (await resolveDeckChoice({ kind: "starter", id: "garen" })).list;
  const used = new Set(
    [annie, garen].flatMap((list) => [list.champion, ...list.mainDeck.map(({ name }) => name)]),
  );
  const out = garen.mainDeck[0]!.name;
  for (const card of getCardCatalog()) {
    if (used.has(card.name)) continue;
    const p2: DeckList = { ...garen, sideboard: [{ name: card.name, count: 1 }] };
    if (applySideboard(p2, [{ out, in: card.name }]).ok) {
      return { p1: annie, p2, out, in: card.name };
    }
  }
  throw new Error("No sideboard card fits the starter deck");
}

let timers: FakeTimers;
let manager: RoomManager;

beforeEach(() => {
  timers = new FakeTimers();
  manager = new RoomManager({
    store: new MemoryOnlineStore({ now: () => timers.now }),
    now: () => timers.now,
    schedule: timers.schedule,
    actionTimeoutMs: 10_000_000,
    disconnectGraceMs: 90_000,
    roomTtlMs: 24 * 60 * 60 * 1000,
    sweepIntervalMs: 0,
    onError: (error) => {
      throw error;
    },
  });
  vi.spyOn(Date, "now").mockImplementation(() => timers.now + CLIENT_SKEW);
});

afterEach(() => vi.restoreAllMocks());

/** Uma sala de melhor de 3; sem `start`, parada no lobby. */
async function table({ start = true } = {}) {
  const decks = await lists();
  const p1 = new Page(manager, "p1");
  const p2 = new Page(manager, "p2");
  p1.send({
    type: "hello",
    v: V,
    action: "create",
    name: "Alice",
    seed: 7,
    deck: { kind: "list", list: decks.p1 },
    bestOf: 3,
  });
  await p1.settle();
  p2.send({
    type: "hello",
    v: V,
    action: "join",
    roomCode: p1.roomCode,
    name: "Bob",
    deck: { kind: "list", list: decks.p2 },
  });
  await p2.settle();
  if (start) {
    p1.send({ type: "ready", v: V, ready: true });
    await p1.settle();
    p2.send({ type: "ready", v: V, ready: true });
    await p2.settle();
  }
  return { p1, p2, decks };
}

/** `loser` concede o jogo corrente pelo próprio controller. */
async function lose(loser: Page) {
  expect(loser.controller!.dispatch({ type: "concede", seat: loser.seat! }).ok).toBe(true);
  await loser.settle();
}

describe("the series on the client (#1488)", () => {
  it("has none in the lobby, also after a reconnect", async () => {
    const { p1 } = await table({ start: false });
    expect(p1.series).toBeNull();
    await p1.drop();
    await p1.resume();
    expect(p1.series).toBeNull();
  });

  it("follows the game, and gets it back after a reconnect", async () => {
    const { p1 } = await table();
    const expected = { phase: "game", game: 1, wins: { p1: 0, p2: 0 } };
    expect(p1.series!.view).toMatchObject(expected);
    expect(p1.series!.deadlineAt).toBeNull();
    await p1.drop();
    await p1.resume();
    expect(p1.series!.view).toMatchObject(expected);
  });

  it("counts the time between games on the client's clock", async () => {
    const { p1, p2 } = await table();
    await lose(p2);
    expect(p1.series!.view).toMatchObject({ phase: "between", game: 2 });
    expect(seriesTimeLeft(p1.series!, Date.now())).toBe(WINDOW);
    timers.now += 60_000;
    expect(seriesTimeLeft(p1.series!, Date.now())).toBe(WINDOW - 60_000);
    await p2.drop();
    await p2.resume();
    expect(seriesTimeLeft(p2.series!, Date.now())).toBe(WINDOW - 60_000);
    timers.now += WINDOW;
    expect(seriesTimeLeft(p2.series!, Date.now())).toBe(0);
  });

  it("sends ready with the swaps and waits for the server", async () => {
    const { p1, p2, decks } = await table();
    await lose(p2);
    const swaps = [{ out: decks.out, in: decks.in }];
    expect(p2.controller!.sendSeriesReady({ swaps })).toBe(true);
    expect(p2.series!.pending).toBe("ready");
    expect(p2.controller!.sendSeriesReady({ swaps })).toBe(false);
    await p2.settle();
    expect(p2.series).toMatchObject({ pending: null, error: null });
    expect(p2.series!.view.between!.ready).toEqual({ p1: false, p2: true });
    expect(p1.series!.view.between!.ready).toEqual({ p1: false, p2: true });

    // Depois de reconectar, o que foi enviado volta a ser um rascunho.
    await p2.drop();
    await p2.resume();
    const { deck, previousDeck } = p2.series!.view;
    expect(previousDeck).toEqual(decks.p2);
    expect(changesOf(previousDeck!, draftFrom(previousDeck!, deck!))).toEqual({ swaps });

    expect(p1.controller!.sendSeriesReady({})).toBe(true);
    await p1.settle();
    for (const page of [p1, p2]) {
      expect(page.series).toMatchObject({ pending: null, deadlineAt: null });
      expect(page.series!.view).toMatchObject({ phase: "game", game: 2 });
    }
  });

  it("says in the next game's view that the loser chooses, not a coin toss", async () => {
    const { p1, p2 } = await table();
    await lose(p2);
    p1.controller!.sendSeriesReady({});
    await p1.settle();
    p2.controller!.sendSeriesReady({});
    await p2.settle();
    for (const page of [p1, p2]) {
      page.controller!.dispatch({ type: "chooseBattlefield", seat: page.seat!, index: 0 });
      await page.settle();
    }
    for (const page of [p1, p2]) {
      expect(page.controller!.getState().setup).toMatchObject({ turnOrderChooser: "p2" });
    }
  });

  it("keeps the reason of a refused ready and lets the player try again", async () => {
    const { p2, decks } = await table();
    await lose(p2);
    p2.controller!.sendSeriesReady({ swaps: [{ out: "Nope", in: decks.in }] });
    await p2.settle();
    expect(p2.series).toMatchObject({
      pending: null,
      error: "Can't swap out Nope: it is not in the Main Deck.",
    });
    expect(p2.controller!.sendSeriesReady({})).toBe(true);
    expect(p2.series!.error).toBeNull();
  });

  it("takes ready back and sends another list, until the game starts", async () => {
    const { p1, p2, decks } = await table();
    await lose(p2);
    expect(p2.controller!.sendSeriesUnready()).toBe(false);
    p2.controller!.sendSeriesReady({ swaps: [{ out: decks.out, in: decks.in }] });
    await p2.settle();

    expect(p2.controller!.sendSeriesUnready()).toBe(true);
    expect(p2.series!.pending).toBe("unready");
    expect(p2.controller!.sendSeriesUnready()).toBe(false);
    await p2.settle();
    expect(p2.series).toMatchObject({ pending: null, error: null });
    for (const page of [p1, p2]) {
      expect(page.series!.view.between!.ready).toEqual({ p1: false, p2: false });
    }

    p2.controller!.sendSeriesReady({});
    await p2.settle();
    p1.controller!.sendSeriesReady({});
    await p1.settle();
    expect(p2.series!.view).toMatchObject({ phase: "game", game: 2 });
    expect(p2.series!.view.deck).toEqual(decks.p2);
    expect(p2.controller!.sendSeriesUnready()).toBe(false);
  });

  it("does not offer to take ready back on a server that cannot", async () => {
    const { p2 } = await table();
    await lose(p2);
    const { canUnready, ...between } = p2.series!.view.between!;
    expect(canUnready).toBe(true);
    p2.controller!.applyServerMessage({
      type: "series",
      v: V,
      series: { ...p2.series!.view, between: { ...between, ready: { p1: false, p2: true } } },
    });
    expect(p2.controller!.sendSeriesUnready()).toBe(false);
    expect(p2.series!.pending).toBeNull();
  });

  it("leaves an error that is not about the series alone, with a request waiting", async () => {
    const { p2 } = await table();
    await lose(p2);
    p2.controller!.sendSeriesReady({});
    p2.controller!.applyServerMessage({
      type: "error",
      v: V,
      code: "rate_limited",
      message: "Too many room actions; slow down",
    });
    expect(p2.series).toMatchObject({ pending: "ready", error: null });
    expect(p2.controller!.sendSeriesReady({})).toBe(false);
    await p2.settle();
    expect(p2.series).toMatchObject({ pending: null, error: null });
  });

  it("does not send ready while disconnected or while a game is running", async () => {
    const { p1, p2 } = await table();
    expect(p1.controller!.sendSeriesReady({})).toBe(false);
    await lose(p2);
    p1.status = "reconnecting";
    expect(p1.controller!.sendSeriesReady({})).toBe(false);
    expect(p1.series!.pending).toBeNull();
  });

  it.each(["game", "between"] as const)("concedes the series during the %s", async (phase) => {
    const { p1, p2 } = await table();
    if (phase === "between") await lose(p2);
    expect(p1.controller!.concedeSeries()).toBe(true);
    expect(p1.series!.pending).toBe("concede");
    await p1.settle();
    for (const page of [p1, p2]) {
      expect(page.series).toMatchObject({ pending: null, error: null, deadlineAt: null });
      expect(page.series!.view).toMatchObject({ phase: "over", winner: "p2", endedBy: "concede" });
    }
    expect(p1.controller!.concedeSeries()).toBe(false);
    await p2.drop();
    await p2.resume();
    expect(p2.series!.view).toMatchObject({ phase: "over", winner: "p2" });
    expect(p2.controller!.sendSeriesReady({})).toBe(false);
  });

  it("keeps the reason of a refused concede", async () => {
    const { p1 } = await table();
    p1.controller!.concedeSeries();
    // O servidor recusa o concede do jogo com `rejected`, sem intentId.
    p1.controller!.applyServerMessage({
      type: "rejected",
      v: V,
      code: "not_allowed",
      message: "That move is not legal right now",
      seq: 0,
    });
    expect(p1.series).toMatchObject({ pending: null, error: "That move is not legal right now" });
    expect(p1.controller!.getLastRejection()).toBeNull();
  });

  it("tells subscribers when the series changes", async () => {
    const { p1 } = await table();
    const listener = vi.fn();
    p1.controller!.subscribe(listener);
    const version = p1.controller!.getVersion();
    p1.controller!.concedeSeries();
    expect(listener).toHaveBeenCalled();
    expect(p1.controller!.getVersion()).toBeGreaterThan(version);
    await p1.settle();
  });
});
