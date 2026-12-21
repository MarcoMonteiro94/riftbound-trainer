import { describe, expect, it, vi } from "vitest";
import { WebSocket as WsClient } from "ws";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import {
  MemoryOnlineStore,
  parseServerMessage,
  type ClientMessage,
  type DeckChoice,
  type GetSavedDeck,
  type MatchSnapshot,
  type ServerMessage,
  type WebSocketLike,
} from "@/lib/sim/online";
import { connectQuickMatch } from "@/lib/sim/client/online/extensions/queue";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { startOnlineServer, type RunningOnlineServer } from "@/server/online/server";

const V = 1 as const;

class TestConnection implements RoomConnection {
  readonly accountId: string;
  readonly id: string;
  readonly messages: ServerMessage[] = [];

  constructor(id: string, accountId = `test-${id}`) {
    this.id = id;
    this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {
    // The queue tests never close sockets from the server side.
  }
}

interface Scheduled {
  readonly callback: () => void;
  readonly ms: number;
  cancelled: boolean;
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

function queueMessage(
  action: "join" | "cancel",
  extra: Partial<Omit<Extract<ClientMessage, { type: "queue" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: V, action, ...extra };
}

function starterDeck(id: "annie" | "garen"): DeckChoice {
  return { kind: "starter", id };
}

function starterList(index: number): DeckList {
  const deck = STARTER_DECKS[index]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

function furniture(options: { ticketTtlMs?: number; getSavedDeck?: GetSavedDeck } = {}) {
  const clock = fakeClock();
  const schedules: Scheduled[] = [];
  const store = new MemoryOnlineStore({ now: clock.now });
  const manager = new RoomManager({
    store,
    now: clock.now,
    onError: () => {},
    sweepIntervalMs: 0,
    ...(options.getSavedDeck === undefined ? {} : { getSavedDeck: options.getSavedDeck }),
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    ticketTtlMs: options.ticketTtlMs ?? 5_000,
    schedule: (callback, ms) => {
      const item: Scheduled = { callback, ms, cancelled: false };
      schedules.push(item);
      return {
        cancel() {
          item.cancelled = true;
        },
      };
    },
  });
  return { clock, schedules, store, manager, queue };
}

function queueMessages(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "queue" }> => message.type === "queue",
  );
}

function matchStarts(connection: TestConnection): MatchSnapshot[] {
  const snapshots: MatchSnapshot[] = [];
  for (const message of connection.messages) {
    if (message.type === "matchStart") snapshots.push(message.snapshot);
    if (message.type === "welcome" && message.snapshot !== undefined) {
      snapshots.push(message.snapshot);
    }
  }
  return snapshots;
}

const ANNIE_ONLY = [
  "Pouty Poro",
  "Mystic Poro",
  "Traveling Merchant",
  "Sneaky Deckhand",
  "Maddened Marauder",
  "Sai Scout",
  "Tibbers",
  "Gust",
  "Incinerate",
  "Flash",
  "Morbid Return",
  "Disintegrate",
  "Firestorm",
  "Annie - Stubborn",
] as const;

const GAREN_ONLY = [
  "Daring Poro",
  "Crackshot Corsair",
  "First Mate",
  "Faithful Manufactor",
  "Noxian Drummer",
  "Vanguard Sergeant",
  "Dune Drake",
  "Petty Officer",
  "Vanguard Attendant",
  "Confront",
  "Back to Back",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Garen - Rugged",
] as const;

function expectHiddenHands(snapshot: MatchSnapshot, seat: "p1" | "p2"): void {
  const other = seat === "p1" ? "p2" : "p1";
  const view = snapshot.view;
  for (const cardId of view.players[other].hand) {
    expect(cardId.startsWith("?")).toBe(true);
    expect(view.cards[cardId]?.defId).toBe("__hidden__");
  }
  for (const [cardId, card] of Object.entries(view.cards)) {
    if (cardId.startsWith("?")) expect(card.defId).toBe("__hidden__");
  }
}

describe("Quick match queue service", () => {
  it("pairs two clients into one room with opposite seats, seq 0 snapshots and no hidden deck leak", async () => {
    const { manager, queue } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(
      alice,
      queueMessage("join", { name: "Alice", deck: starterDeck("annie") }),
    );
    expect(queueMessages(alice).at(-1)).toMatchObject({ type: "queue", state: "waiting" });
    expect(queue.pendingCount).toBe(1);

    await manager.handleMessage(
      bob,
      queueMessage("join", { name: "Bob", deck: starterDeck("garen") }),
    );
    expect(queue.pendingCount).toBe(0);

    const aliceMatched = queueMessages(alice).at(-1);
    const bobMatched = queueMessages(bob).at(-1);
    expect(aliceMatched).toMatchObject({ type: "queue", state: "matched", seat: "p1" });
    expect(bobMatched).toMatchObject({ type: "queue", state: "matched", seat: "p2" });
    expect(aliceMatched?.roomCode).toBeTruthy();
    expect(bobMatched?.roomCode).toBe(aliceMatched?.roomCode);
    expect(aliceMatched?.token).toBeTruthy();
    expect(bobMatched?.token).toBeTruthy();
    expect(aliceMatched?.token).not.toBe(bobMatched?.token);

    const aliceStart = matchStarts(alice).at(-1);
    const bobStart = matchStarts(bob).at(-1);
    expect(aliceStart?.seq).toBe(0);
    expect(bobStart?.seq).toBe(0);
    expect(aliceStart?.view.status.kind).toBe("setup");
    expect(bobStart?.view.status.kind).toBe("setup");
    expect(aliceStart && bobStart && aliceStart.matchId === bobStart.matchId).toBe(true);
    const legendName = (snapshot: MatchSnapshot, seat: "p1" | "p2"): string | undefined => {
      const zone = snapshot.view.players[seat].legendZone;
      const cardId = zone[0];
      const card = cardId === undefined ? undefined : snapshot.view.cards[cardId];
      return card === undefined ? undefined : snapshot.defs[card.defId]?.name;
    };
    expect(legendName(aliceStart!, "p1")).toBe("Annie - Dark Child");
    expect(legendName(bobStart!, "p2")).toBe("Garen - Might of Demacia");

    expectHiddenHands(aliceStart!, "p1");
    expectHiddenHands(bobStart!, "p2");
    const aliceWire = JSON.stringify(alice.messages);
    const bobWire = JSON.stringify(bob.messages);
    for (const name of GAREN_ONLY) expect(aliceWire).not.toContain(name);
    for (const name of ANNIE_ONLY) expect(bobWire).not.toContain(name);

    // The token resumes the matched seat at snapshot seq 0.
    const resume = new TestConnection("resume-p2", "test-bob");
    await manager.handleMessage(resume, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: aliceMatched!.roomCode!,
      token: bobMatched!.token!,
    });
    const welcome = resume.messages.find((message) => message.type === "welcome");
    expect(welcome).toMatchObject({ type: "welcome", seat: "p2", role: "player" });
    if (welcome?.type === "welcome") {
      expect(welcome.snapshot?.seq).toBe(0);
      expect(welcome.snapshot?.view.status.kind).toBe("setup");
      expectHiddenHands(welcome.snapshot!, "p2");
    }
  });

  it("never pairs a socket with itself and keeps a third player waiting", async () => {
    const { manager, queue } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    const carol = new TestConnection("carol");

    await manager.handleMessage(alice, queueMessage("join", { deck: starterDeck("annie") }));
    await manager.handleMessage(alice, queueMessage("join", { deck: starterDeck("annie") }));
    expect(queue.pendingCount).toBe(1);
    expect(queueMessages(alice).some((message) => message.state === "matched")).toBe(false);

    await manager.handleMessage(bob, queueMessage("join", { deck: starterDeck("garen") }));
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "matched", seat: "p1" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "matched", seat: "p2" });

    await manager.handleMessage(carol, queueMessage("join", { deck: starterDeck("annie") }));
    expect(queue.pendingCount).toBe(1);
    expect(queueMessages(carol)).toEqual([
      expect.objectContaining({ type: "queue", state: "waiting" }),
    ]);
    expect(queueMessages(carol).some((message) => message.state === "matched")).toBe(false);
  });

  it("cancel removes the waiting ticket and clears its timer", async () => {
    const { manager, queue, schedules } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(alice, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);
    expect(schedules).toHaveLength(1);
    expect(schedules[0]!.cancelled).toBe(false);

    await manager.handleMessage(alice, queueMessage("cancel"));
    expect(queueMessages(alice).at(-1)).toMatchObject({ type: "queue", state: "cancelled" });
    expect(queue.pendingCount).toBe(0);
    expect(schedules[0]!.cancelled).toBe(true);

    await manager.handleMessage(bob, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);
    expect(queueMessages(bob).some((message) => message.state === "matched")).toBe(false);
  });

  it("closing a waiting socket removes its ticket", async () => {
    const { manager, queue } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(alice, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);
    await manager.handleDisconnect(alice);
    expect(queue.pendingCount).toBe(0);

    await manager.handleMessage(bob, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);
    expect(queueMessages(bob).some((message) => message.state === "matched")).toBe(false);
  });

  it("expires a waiting ticket after the TTL and notifies cancelled", async () => {
    const { manager, queue, clock, schedules } = furniture({ ticketTtlMs: 1_000 });
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(alice, queueMessage("join"));
    expect(schedules).toHaveLength(1);
    expect(schedules[0]!.ms).toBe(1_000);

    clock.advance(1_000);
    schedules[0]!.callback();
    await manager.drain();

    expect(queueMessages(alice).at(-1)).toMatchObject({ type: "queue", state: "cancelled" });
    expect(queue.pendingCount).toBe(0);

    await manager.handleMessage(bob, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);
    expect(queueMessages(bob).some((message) => message.state === "matched")).toBe(false);
  });

  it("shutdown cleanup cancels every waiting ticket and timer", async () => {
    const { manager, queue, schedules } = furniture();
    const alice = new TestConnection("alice");
    await manager.handleMessage(alice, queueMessage("join"));
    expect(queue.pendingCount).toBe(1);

    queue.close();
    expect(queue.pendingCount).toBe(0);
    expect(schedules[0]!.cancelled).toBe(true);
  });

  it("rejects an invalid deck without entering the queue", async () => {
    const { manager, queue } = furniture();
    const alice = new TestConnection("alice");
    const list = starterList(0);
    const invalid: DeckList = { ...list, mainDeck: list.mainDeck.slice(0, 1) };

    await manager.handleMessage(
      alice,
      queueMessage("join", { deck: { kind: "list", list: invalid } }),
    );
    expect(queue.pendingCount).toBe(0);
    expect(alice.messages.at(-1)).toMatchObject({ type: "error", code: "invalid_deck" });
  });

  it("validates a saved deck choice for the ticket and keeps the other seat's fallback", async () => {
    const { manager } = furniture({
      getSavedDeck: (id) =>
        id === "deck-saved" ? { name: "Saved Garen", list: starterList(1) } : null,
    });
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(
      alice,
      queueMessage("join", { name: "Alice", deck: { kind: "saved", id: "deck-saved" } }),
    );
    await manager.handleMessage(bob, queueMessage("join", { name: "Bob" }));
    const aliceStart = matchStarts(alice).at(-1)!;
    const bobStart = matchStarts(bob).at(-1)!;
    const legendName = (snapshot: MatchSnapshot, seat: "p1" | "p2"): string | undefined => {
      const cardId = snapshot.view.players[seat].legendZone[0];
      const card = cardId === undefined ? undefined : snapshot.view.cards[cardId];
      return card === undefined ? undefined : snapshot.defs[card.defId]?.name;
    };
    expect(legendName(aliceStart, "p1")).toBe("Garen - Might of Demacia");
    expect(legendName(bobStart, "p2")).toBe("Annie - Dark Child");
  });

  it("uses each ticket's chosen deck for its seat and falls back to Annie when omitted", async () => {
    const { manager } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(alice, queueMessage("join", { name: "Alice" }));
    await manager.handleMessage(bob, queueMessage("join", { name: "Bob" }));
    const aliceStart = matchStarts(alice).at(-1)!;
    const bobStart = matchStarts(bob).at(-1)!;
    const legendName = (snapshot: MatchSnapshot, seat: "p1" | "p2"): string | undefined => {
      const cardId = snapshot.view.players[seat].legendZone[0];
      const card = cardId === undefined ? undefined : snapshot.view.cards[cardId];
      return card === undefined ? undefined : snapshot.defs[card.defId]?.name;
    };
    expect(legendName(aliceStart, "p1")).toBe("Annie - Dark Child");
    expect(legendName(bobStart, "p2")).toBe("Annie - Dark Child");
    expect(JSON.stringify(alice.messages)).not.toContain("Garen - Might of Demacia");
    expect(JSON.stringify(bob.messages)).not.toContain("Garen - Might of Demacia");
  });
});

class TestWsClient {
  static nextAccount = 1;
  readonly ws: WsClient;
  readonly messages: ServerMessage[] = [];
  readonly authToken = `test-token-${TestWsClient.nextAccount++}`;

  constructor(url: string) {
    this.ws = new WsClient(url);
    this.ws.on("message", (data) => {
      const raw = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
      const parsed = parseServerMessage(raw);
      if (parsed.ok) this.messages.push(parsed.message);
    });
    this.ws.on("error", () => {});
  }

  async waitOpen(timeout = 5_000): Promise<void> {
    await waitFor(() => (this.ws.readyState === 1 ? true : undefined), "socket open", timeout);
  }

  send(message: ClientMessage): void {
    const outgoing =
      (message.type === "hello" || message.type === "queue") && message.authToken === undefined
        ? { ...message, authToken: this.authToken }
        : message;
    this.ws.send(JSON.stringify(outgoing));
  }

  async waitForMessage<T extends ServerMessage>(
    predicate: (message: ServerMessage) => message is T,
    timeout = 5_000,
  ): Promise<T> {
    return waitFor(
      () => this.messages.find((message) => predicate(message)),
      "server message",
      timeout,
    );
  }

  close(): void {
    if (this.ws.readyState === 1 || this.ws.readyState === 0) this.ws.close();
  }
}

async function waitFor<T>(
  probe: () => T | undefined | null | false,
  label: string,
  timeout = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = probe();
    if (value !== undefined && value !== null && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Quick match over the WebSocket server", () => {
  let server: RunningOnlineServer;

  it("accepts queue before hello and emits redacted seq 0 snapshots to both seats", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token.startsWith("test-token") ? { id: `acct-${token}`, email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      handshakeTimeoutMs: 250,
    });
    const alice = new TestWsClient(server.wsUrl);
    await alice.waitOpen();

    alice.send(queueMessage("join", { name: "Alice", deck: starterDeck("annie") }));
    await alice.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "queue" }> =>
        message.type === "queue" && message.state === "waiting",
    );
    // Queue activity clears the hello handshake timer while waiting.
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(alice.ws.readyState).toBe(1);

    // An unpaired queue socket still cannot send player actions.
    alice.send({
      type: "intent",
      v: V,
      intentId: "waiting-intent",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    const waitingError = await alice.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "error" }> =>
        message.type === "error" && message.message === "Expected a hello message first",
    );
    expect(waitingError.code).toBe("unauthorized");

    const bob = new TestWsClient(server.wsUrl);
    await bob.waitOpen();
    bob.send(queueMessage("join", { name: "Bob", deck: starterDeck("garen") }));
    const aliceMatched = await alice.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "queue" }> =>
        message.type === "queue" && message.state === "matched",
    );
    const bobMatched = await bob.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "queue" }> =>
        message.type === "queue" && message.state === "matched",
    );
    expect(aliceMatched.roomCode).toBe(bobMatched.roomCode);
    expect(aliceMatched.seat).toBe("p1");
    expect(bobMatched.seat).toBe("p2");
    expect(aliceMatched.token).toBeTruthy();
    expect(bobMatched.token).toBeTruthy();

    const aliceStart = await alice.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
        message.type === "matchStart",
    );
    const bobStart = await bob.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
        message.type === "matchStart",
    );
    expect(aliceStart.snapshot.seq).toBe(0);
    expect(bobStart.snapshot.seq).toBe(0);
    expect(aliceStart.snapshot.view.status.kind).toBe("setup");
    expect(bobStart.snapshot.view.status.kind).toBe("setup");
    expectHiddenHands(aliceStart.snapshot, "p1");
    expectHiddenHands(bobStart.snapshot, "p2");

    const wireA = JSON.stringify(alice.messages);
    const wireB = JSON.stringify(bob.messages);
    for (const name of GAREN_ONLY) expect(wireA).not.toContain(name);
    for (const name of ANNIE_ONLY) expect(wireB).not.toContain(name);

    // Both matched queue sockets can play setup intents without a hello/resume.
    const alicePick = aliceStart.snapshot.legal.find(
      (intent) => intent.type === "chooseBattlefield",
    );
    expect(alicePick).toBeDefined();
    alice.send({
      type: "intent",
      v: V,
      intentId: "queue-setup-p1",
      expectedSeq: 0,
      intent: alicePick!,
    });
    const bobAfterP1 = await bob.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "state" }> =>
        message.type === "state" && message.seq === 1,
    );
    const bobPick = bobAfterP1.legal.find((intent) => intent.type === "chooseBattlefield");
    expect(bobPick).toBeDefined();
    bob.send({
      type: "intent",
      v: V,
      intentId: "queue-setup-p2",
      expectedSeq: 1,
      intent: bobPick!,
    });
    await Promise.all([
      alice.waitForMessage(
        (message): message is Extract<ServerMessage, { type: "state" }> =>
          message.type === "state" && message.seq === 2,
      ),
      bob.waitForMessage(
        (message): message is Extract<ServerMessage, { type: "state" }> =>
          message.type === "state" && message.seq === 2,
      ),
    ]);
    const afterMatch = (client: TestWsClient, start: ServerMessage) => {
      const index = client.messages.indexOf(start);
      return index === -1 ? client.messages : client.messages.slice(index);
    };
    expect(
      afterMatch(alice, aliceStart).some(
        (message) => message.type === "error" && message.code === "unauthorized",
      ),
    ).toBe(false);
    expect(
      afterMatch(bob, bobStart).some(
        (message) => message.type === "error" && message.code === "unauthorized",
      ),
    ).toBe(false);

    alice.close();
    bob.close();
    await server.close();
  });

  it("cancels all pending tickets on server shutdown", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token.startsWith("test-token") ? { id: `acct-${token}`, email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
    });
    const alice = new TestWsClient(server.wsUrl);
    await alice.waitOpen();
    alice.send(queueMessage("join"));
    await alice.waitForMessage(
      (message): message is Extract<ServerMessage, { type: "queue" }> =>
        message.type === "queue" && message.state === "waiting",
    );
    expect(server.queue.pendingCount).toBe(1);
    await server.close();
    expect(server.queue.pendingCount).toBe(0);
  });
});

class FakeSocket implements WebSocketLike {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: { readonly code?: number; readonly reason?: string }) => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("socket not open");
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
}

function socketFactory() {
  const created: FakeSocket[] = [];
  class TestSocket extends FakeSocket {
    constructor() {
      super();
      created.push(this);
    }
  }
  return { created, TestSocket };
}

describe("Quick match client", () => {
  it("cancelling before the socket opens disposes locally without an error", () => {
    const { created, TestSocket } = socketFactory();
    const statuses: string[] = [];
    const errors: ServerMessage[] = [];
    const client = connectQuickMatch({
      url: "ws://example.test/ws",
      WebSocketImpl: TestSocket,
      onQueue: () => {},
      onError: (message) => errors.push(message),
      onStatus: (status) => statuses.push(status),
    });
    const socket = created[0]!;

    expect(client.status).toBe("connecting");
    expect(client.cancel()).toBe(false);
    expect(socket.closed).toBe(true);
    expect(socket.sent).toEqual([]);
    expect(errors).toEqual([]);
    expect(statuses).toEqual([]);
    expect(client.status).toBe("closed");
  });

  it("cancelling once connected sends queue cancel and waits for the server", () => {
    const { created, TestSocket } = socketFactory();
    const statuses: string[] = [];
    const client = connectQuickMatch({
      url: "ws://example.test/ws",
      WebSocketImpl: TestSocket,
      onQueue: () => {},
      onError: () => {},
      onStatus: (status) => statuses.push(status),
    });
    const socket = created[0]!;

    socket.open();
    expect(client.status).toBe("connected");
    expect(client.cancel()).toBe(true);
    expect(socket.closed).toBe(false);
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({
      type: "queue",
      action: "cancel",
    });
    expect(statuses).toEqual(["connected"]);
  });

  it("cancelling after the send fails also falls back to a local dispose", () => {
    const { created, TestSocket } = socketFactory();
    const client = connectQuickMatch({
      url: "ws://example.test/ws",
      WebSocketImpl: TestSocket,
      onQueue: () => {},
      onError: () => {},
    });
    const socket = created[0]!;

    socket.open();
    vi.spyOn(socket, "send").mockImplementation(() => {
      throw new Error("socket went away");
    });
    expect(client.cancel()).toBe(false);
    expect(socket.closed).toBe(true);
    expect(client.status).toBe("closed");
  });
});
