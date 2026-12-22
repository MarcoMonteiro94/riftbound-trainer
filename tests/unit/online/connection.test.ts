import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectOnline,
  type OnlineConnectionHandlers,
  type WebSocketLike,
} from "@/lib/sim/online/connection";
import type { ClientMessage, MatchSnapshot, ServerMessage } from "@/lib/sim/online/protocol";

class FakeSocket implements WebSocketLike {
  static instances: FakeSocket[] = [];
  readonly url: string;
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  clientClosed: { code?: number; reason?: string } | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(message: unknown): void {
    this.onmessage?.({
      data: typeof message === "string" ? message : JSON.stringify(message),
    });
  }

  serverClose(code = 1006, reason = ""): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  close(code?: number, reason?: string): void {
    this.clientClosed = { code, reason };
    this.readyState = 3;
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("socket is not open");
    this.sent.push(data);
  }
}

function snapshot(seq: number, matchId = "m1"): MatchSnapshot {
  return {
    matchId,
    seq,
    view: { seq } as MatchSnapshot["view"],
    defs: {},
    legal: [],
    log: [],
    clocks: { actionDeadlineAt: {}, disconnectDeadlineAt: {} },
    presence: {
      seats: {
        p1: { connected: true, name: "Alice" },
        p2: { connected: true, name: "Bob" },
      },
      spectators: 0,
    },
    rematch: { status: "idle", votes: [] },
    practice: false,
    mode: "casual",
    history: { canUndo: false, canRedo: false, position: 0, total: 0 },
  };
}

function roomView(code = "ABCD2345") {
  return {
    code,
    hostSeat: "p1" as const,
    status: "lobby" as const,
    seats: {},
    matchId: null,
    rematch: { status: "idle" as const, votes: [] },
    spectatorCount: 0,
    canSpectate: false,
    practice: false,
    mode: "casual" as const,
  };
}

function welcome(
  options: { seq?: number; matchId?: string; token?: string; code?: string } = {},
): ServerMessage {
  const code = options.code ?? "ABCD2345";
  return {
    type: "welcome",
    v: 1,
    role: "player",
    seat: "p1",
    roomCode: code,
    ...(options.token === undefined ? {} : { token: options.token }),
    room: roomView(code),
    ...(options.seq === undefined
      ? {}
      : { snapshot: snapshot(options.seq, options.matchId ?? "m1") }),
  };
}

function matchStart(seq: number, matchId = "m1"): ServerMessage {
  return { type: "matchStart", v: 1, snapshot: snapshot(seq, matchId) };
}

function stateMessage(seq: number, matchId = "m1"): ServerMessage {
  return {
    type: "state",
    v: 1,
    matchId,
    seq,
    view: { seq } as MatchSnapshot["view"],
    legal: [],
    defsAdded: {},
    entry: { intent: { type: "endTurn", seat: "p1" }, events: [], seen: {} },
    clocks: { actionDeadlineAt: {}, disconnectDeadlineAt: {} },
    presence: snapshot(seq, matchId).presence,
    rematch: { status: "idle", votes: [] },
  };
}

function collectHandlers() {
  const messages: ServerMessage[] = [];
  const statuses: { status: string; code?: number; reason?: string }[] = [];
  const handlers: OnlineConnectionHandlers = {
    onMessage: (message) => messages.push(message),
    onStatus: (status, info) =>
      statuses.push({
        status,
        ...(info?.code === undefined ? {} : { code: info.code }),
        ...(info?.reason === undefined ? {} : { reason: info.reason }),
      }),
  };
  return { messages, statuses, handlers };
}

const HELLO: Extract<ClientMessage, { type: "hello" }> = {
  type: "hello",
  v: 1,
  action: "create",
  name: "Alice",
};

describe("OnlineConnection", () => {
  beforeEach(() => {
    FakeSocket.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends hello on open and forwards parsed server messages", () => {
    const { messages, statuses, handlers } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      hello: () => HELLO,
    });
    expect(FakeSocket.instances).toHaveLength(1);
    expect(connection.status).toBe("connecting");
    const socket = FakeSocket.instances[0]!;
    socket.open();
    expect(connection.status).toBe("connected");
    expect(statuses.map((entry) => entry.status)).toEqual(["connected"]);
    expect(socket.sent.map((raw) => JSON.parse(raw))).toEqual([HELLO]);

    socket.receive(welcome({ token: "tok" }));
    socket.receive("not json");
    socket.receive({ type: "error", v: 99, code: "invalid_message", message: "bad version" });
    expect(messages.map((message) => message.type)).toEqual(["welcome"]);
    connection.dispose();
  });

  it("forwards a large spectator welcome snapshot above 64 KiB to the handler", () => {
    const { handlers, messages } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    const large: ServerMessage = {
      type: "welcome",
      v: 1,
      role: "spectator",
      roomCode: "ABCD2345",
      room: roomView(),
      snapshot: {
        ...snapshot(1),
        view: { pad: "x".repeat(100 * 1024) } as unknown as MatchSnapshot["view"],
      },
    };
    const raw = JSON.stringify(large);
    expect(Buffer.byteLength(raw, "utf8")).toBeGreaterThan(64 * 1024);
    socket.receive(raw);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      type: "welcome",
      role: "spectator",
      snapshot: { seq: 1 },
    });
    connection.dispose();
  });

  it("reconnects with backoff after an unexpected close and re-runs hello", () => {
    const { handlers, statuses } = collectHandlers();
    let token = "first";
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      backoff: [100, 200],
      random: () => 1,
      pingIntervalMs: 0,
      hello: () => ({ ...HELLO, action: "resume", roomCode: "ABCD2345", token }),
    });
    const first = FakeSocket.instances[0]!;
    first.open();
    token = "second";
    first.serverClose(1006, "network");

    expect(connection.status).toBe("reconnecting");
    vi.advanceTimersByTime(99);
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(2);
    const second = FakeSocket.instances[1]!;
    second.open();
    expect(connection.status).toBe("connected");
    expect(JSON.parse(second.sent[0]!)).toMatchObject({
      action: "resume",
      token: "second",
    });
    expect(statuses.map((entry) => entry.status)).toEqual([
      "connected",
      "reconnecting",
      "connected",
    ]);
    connection.dispose();
  });

  it("does not reconnect on close 4001 (replaced) and reports closed", () => {
    const { handlers, messages, statuses } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.serverClose(4001, "replaced");
    expect(connection.status).toBe("closed");
    expect(statuses.at(-1)).toMatchObject({ status: "closed", code: 4001, reason: "replaced" });
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(messages).toEqual([]);
  });

  it("ignores snapshot/state messages with seq <= currentSeq for the same match", () => {
    const { handlers, messages } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.receive(welcome({ seq: 1, matchId: "m1", token: "tok" }));
    socket.receive(matchStart(1, "m1"));
    socket.receive(stateMessage(1, "m1"));
    socket.receive(stateMessage(2, "m1"));
    socket.receive(stateMessage(2, "m1"));
    socket.receive({ type: "stateSync", v: 1, snapshot: snapshot(3, "m1") });
    socket.receive({ type: "stateSync", v: 1, snapshot: snapshot(3, "m1") });
    socket.receive({ type: "stateSync", v: 1, snapshot: snapshot(2, "m1") });
    socket.receive(matchStart(0, "m2"));
    socket.receive(stateMessage(1, "m2"));
    expect(
      messages.map((message) => ({
        type: message.type,
        seq:
          message.type === "welcome"
            ? message.snapshot?.seq
            : message.type === "matchStart"
              ? message.snapshot.seq
              : message.type === "state"
                ? message.seq
                : message.type === "stateSync"
                  ? message.snapshot.seq
                  : undefined,
      })),
    ).toEqual([
      { type: "welcome", seq: 1 },
      { type: "state", seq: 2 },
      { type: "stateSync", seq: 3 },
      { type: "matchStart", seq: 0 },
      { type: "state", seq: 1 },
    ]);
    connection.dispose();
  });

  it("forwards a rehydration welcome at the same seq and keeps dropping older ones", () => {
    const { handlers, messages } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    const first = welcome({ seq: 1, matchId: "m1", token: "tok" });
    if (first.type !== "welcome" || first.snapshot === undefined) throw new Error("bad fixture");
    socket.receive(first);
    const rematch = {
      status: "waiting" as const,
      votes: ["p1" as const],
    };
    socket.receive({
      ...first,
      room: { ...first.room, rematch },
      snapshot: { ...first.snapshot, rematch },
    });
    socket.receive({
      ...first,
      room: { ...first.room, rematch: { status: "idle" as const, votes: [] } },
      snapshot: { ...first.snapshot, seq: 0, rematch: { status: "idle" as const, votes: [] } },
    });
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({
      type: "welcome",
      room: { rematch },
      snapshot: { seq: 1, matchId: "m1", rematch },
    });
    connection.dispose();
  });

  it("returns false while offline and never queues messages for the next connection", () => {
    const { handlers } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      backoff: [100],
      random: () => 1,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const first = FakeSocket.instances[0]!;
    expect(connection.send({ type: "ready", v: 1, ready: true })).toBe(false);
    first.open();
    first.serverClose(1000, "dropped");
    expect(connection.status).toBe("reconnecting");
    expect(connection.send({ type: "ready", v: 1, ready: true })).toBe(false);
    vi.advanceTimersByTime(100);
    const second = FakeSocket.instances[1]!;
    second.open();
    expect(second.sent.map((raw) => JSON.parse(raw).type)).toEqual(["hello"]);
    expect(connection.send({ type: "ready", v: 1, ready: true })).toBe(true);
    expect(second.sent.map((raw) => JSON.parse(raw).type)).toEqual(["hello", "ready"]);
    connection.dispose();
  });

  it("sends periodic protocol pings and forwards pongs", () => {
    const { handlers, messages } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 1000,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    vi.advanceTimersByTime(1000);
    const pings = socket.sent.slice(1).map((raw) => JSON.parse(raw));
    expect(pings).toEqual([{ type: "ping", v: 1, nonce: 1 }]);
    socket.receive({ type: "pong", v: 1, nonce: 1, now: 5000 });
    expect(messages.map((message) => message.type)).toEqual(["pong"]);
    vi.advanceTimersByTime(1000);
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: "ping", v: 1, nonce: 2 });
    connection.dispose();
  });

  it("treats a missing pong as a dead socket, closes it and reconnects", () => {
    const { handlers, statuses } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      backoff: [100],
      random: () => 1,
      pingIntervalMs: 1000,
      heartbeatTimeoutMs: 400,
      hello: () => HELLO,
    });
    const first = FakeSocket.instances[0]!;
    first.open();
    vi.advanceTimersByTime(1000);
    expect(JSON.parse(first.sent.at(-1)!)).toEqual({ type: "ping", v: 1, nonce: 1 });
    vi.advanceTimersByTime(399);
    expect(connection.status).toBe("connected");
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(first.clientClosed).toEqual({ code: 4000, reason: "heartbeat timeout" });
    expect(connection.status).toBe("reconnecting");
    expect(statuses.map((entry) => entry.status)).toEqual(["connected", "reconnecting"]);
    vi.advanceTimersByTime(100);
    expect(FakeSocket.instances).toHaveLength(2);
    const second = FakeSocket.instances[1]!;
    second.open();
    expect(connection.status).toBe("connected");
    connection.dispose();
  });

  it("keeps the connection alive when pongs answer the pings", () => {
    const { handlers, statuses } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      backoff: [100],
      random: () => 1,
      pingIntervalMs: 1000,
      heartbeatTimeoutMs: 400,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    for (let round = 0; round < 3; round += 1) {
      vi.advanceTimersByTime(1000);
      expect(JSON.parse(socket.sent.at(-1)!)).toEqual({
        type: "ping",
        v: 1,
        nonce: round + 1,
      });
      socket.receive({ type: "pong", v: 1, nonce: round + 1, now: 1 });
    }
    expect(connection.status).toBe("connected");
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses.map((entry) => entry.status)).toEqual(["connected"]);
    connection.dispose();
  });

  it("backs off across attempts and stops after maxAttempts", () => {
    const { handlers, statuses } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      backoff: [100, 200],
      random: () => 1,
      maxAttempts: 2,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    FakeSocket.instances[0]!.serverClose(1006, "drop-1");
    expect(connection.status).toBe("reconnecting");
    vi.advanceTimersByTime(100);
    expect(FakeSocket.instances).toHaveLength(2);
    FakeSocket.instances[1]!.serverClose(1006, "drop-2");
    expect(connection.status).toBe("reconnecting");
    vi.advanceTimersByTime(199);
    expect(FakeSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(3);
    FakeSocket.instances[2]!.serverClose(1006, "drop-3");
    expect(connection.status).toBe("closed");
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.instances).toHaveLength(3);
    expect(statuses.map((entry) => entry.status)).toEqual(["reconnecting", "closed"]);
  });

  it("close stops reconnection and further status changes", () => {
    const { handlers, statuses } = collectHandlers();
    const connection = connectOnline({
      url: "ws://example.test/ws",
      handlers,
      WebSocketImpl: FakeSocket,
      pingIntervalMs: 0,
      hello: () => HELLO,
    });
    const socket = FakeSocket.instances[0]!;
    socket.open();
    connection.close(1000, "bye");
    expect(socket.clientClosed).toEqual({ code: 1000, reason: "bye" });
    expect(connection.status).toBe("closed");
    expect(connection.send(HELLO)).toBe(false);
    vi.advanceTimersByTime(5_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses.map((entry) => entry.status)).toEqual(["connected", "closed"]);
  });
});
