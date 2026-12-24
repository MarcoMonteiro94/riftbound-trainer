import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket as WsClient } from "ws";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import {
  MAX_SERVER_MESSAGE_BYTES,
  parseServerMessage,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import {
  DEFAULT_MAX_BUFFERED_BYTES,
  sendServerMessage,
  startOnlineServer,
  type RunningOnlineServer,
  type SendableSocket,
} from "@/server/online/server";

const V = 1 as const;

class TestWsClient {
  readonly ws: WsClient;
  readonly messages: ServerMessage[] = [];
  closedInfo: { code: number; reason: string } | null = null;

  constructor(url: string) {
    this.ws = new WsClient(url);
    this.ws.on("message", (data) => {
      const raw = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
      const parsed = parseServerMessage(raw);
      if (parsed.ok) this.messages.push(parsed.message);
    });
    this.ws.on("close", (code, reason) => {
      this.closedInfo = { code, reason: reason.toString() };
    });
    this.ws.on("error", () => {
      // Connection errors surface through close.
    });
  }

  get isClosed(): boolean {
    return this.closedInfo !== null;
  }

  async waitOpen(timeout = 5_000): Promise<void> {
    await waitFor(() => (this.ws.readyState === 1 ? true : undefined), "socket open", timeout);
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  close(code = 1000, reason = ""): void {
    if (this.ws.readyState === 1 || this.ws.readyState === 0) this.ws.close(code, reason);
  }

  async waitClose(timeout = 5_000): Promise<{ code: number; reason: string }> {
    return waitFor(() => this.closedInfo ?? undefined, "socket close", timeout);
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

type MessageOf<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;

function byType<T extends ServerMessage["type"]>(
  type: T,
): (message: ServerMessage) => message is MessageOf<T> {
  return (message): message is MessageOf<T> => message.type === type;
}

function waitForMessage<T extends ServerMessage>(
  client: TestWsClient,
  predicate: (message: ServerMessage) => message is T,
  fromIndex?: number,
  timeout?: number,
): Promise<T>;
function waitForMessage(
  client: TestWsClient,
  predicate: (message: ServerMessage) => boolean,
  fromIndex?: number,
  timeout?: number,
): Promise<ServerMessage>;
function waitForMessage(
  client: TestWsClient,
  predicate: (message: ServerMessage) => boolean,
  fromIndex = 0,
  timeout = 5_000,
): Promise<ServerMessage> {
  return waitFor(
    () => {
      for (let i = fromIndex; i < client.messages.length; i += 1) {
        const message = client.messages[i]!;
        if (predicate(message)) return message;
      }
      return undefined;
    },
    "server message",
    timeout,
  );
}

interface LatestWire {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
}

function latest(client: TestWsClient): LatestWire | null {
  let current: LatestWire | null = null;
  const fromSnapshot = (snapshot: MatchSnapshot): LatestWire => ({
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
  });
  for (const message of client.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "state") {
      current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
      };
    }
  }
  return current;
}

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, authToken: "test-token", ...extra };
}

async function openClient(url: string): Promise<TestWsClient> {
  const client = new TestWsClient(url);
  await client.waitOpen();
  return client;
}

async function createRoom(
  wsUrl: string,
  seed = 7,
): Promise<{
  p1: TestWsClient;
  code: string;
  token1: string;
  welcome: Extract<ServerMessage, { type: "welcome" }>;
}> {
  const p1 = await openClient(wsUrl);
  p1.send(hello("create", { name: "Alice", seed }));
  const welcome = await waitForMessage(p1, byType("welcome"));
  return { p1, code: welcome.roomCode, token1: welcome.token!, welcome };
}

async function joinRoom(
  wsUrl: string,
  code: string,
  name = "Bob",
): Promise<{
  p2: TestWsClient;
  token2: string;
  welcome: Extract<ServerMessage, { type: "welcome" }>;
}> {
  const p2 = await openClient(wsUrl);
  p2.send(hello("join", { roomCode: code, name }));
  const welcome = await waitForMessage(p2, byType("welcome"));
  return { p2, token2: welcome.token!, welcome };
}

async function readyBoth(p1: TestWsClient, p2: TestWsClient): Promise<void> {
  p1.send({ type: "ready", v: V, ready: true });
  p2.send({ type: "ready", v: V, ready: true });
  await Promise.all([
    waitForMessage(p1, byType("matchStart")),
    waitForMessage(p2, byType("matchStart")),
  ]);
}

function pickSetupIntent(legal: readonly IntentInput[]): IntentInput | null {
  const candidates = legal.filter((intent) => intent.type !== "concede");
  return (
    candidates.find((intent) => intent.type === "passPriority") ??
    candidates.find((intent) => intent.type === "passFocus") ??
    candidates.find((intent) => intent.type === "decide") ??
    candidates.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
    candidates.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
    candidates.find((intent) => intent.type === "chooseTurnOrder") ??
    candidates.find((intent) => intent.type === "startGame") ??
    candidates.find((intent) => intent.type === "chooseBattlefield") ??
    candidates.find((intent) => intent.type === "endTurn") ??
    null
  );
}

function isP1Main(current: LatestWire): boolean {
  return (
    current.view.status.kind === "playing" &&
    current.view.turn.phase === "main" &&
    current.view.turn.turnPlayer === "p1"
  );
}

async function sendIntentAndWait(
  sender: TestWsClient,
  watchers: readonly TestWsClient[],
  current: LatestWire,
  intent: IntentInput,
  intentId: string,
): Promise<void> {
  const nextSeq = current.seq + 1;
  sender.send({
    type: "intent",
    v: V,
    intentId,
    expectedSeq: current.seq,
    intent,
  });
  await waitFor(
    () => (watchers.every((client) => (latest(client)?.seq ?? -1) >= nextSeq) ? true : undefined),
    `state seq ${nextSeq}`,
  );
}

async function driveToP1Main(p1: TestWsClient, p2: TestWsClient): Promise<void> {
  let counter = 0;
  for (let step = 0; step < 60; step += 1) {
    const p1State = latest(p1);
    if (p1State !== null && isP1Main(p1State)) return;
    const p2State = latest(p2);
    for (const [client, state] of [
      [p1, p1State],
      [p2, p2State],
    ] as const) {
      if (state === null) continue;
      const intent = pickSetupIntent(state.legal);
      if (intent === null) continue;
      await sendIntentAndWait(client, [p1, p2], state, intent, `drive-${counter++}`);
      break;
    }
  }
  throw new Error("Setup did not reach the p1 main phase");
}

describe("online WebSocket server", () => {
  let server: RunningOnlineServer;

  beforeEach(async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
    });
  });

  afterEach(async () => {
    await server.close();
  });

  it("opens a best of 3 only for a socket that asked with ?series=1 (#1487)", async () => {
    const old = await openClient(server.wsUrl);
    old.send(hello("create", { bestOf: 3 }));
    expect((await waitForMessage(old, byType("error"))).code).toBe("not_allowed");
    old.close();

    const current = await openClient(`${server.wsUrl}?series=1`);
    current.send(hello("create", { bestOf: 3 }));
    const welcome = await waitForMessage(current, byType("welcome"));
    expect(welcome.room.status).toBe("lobby");
    current.close();
  });

  it("serves health, creates/joins rooms, redacts per-seat frames and rejects bad handshakes", async () => {
    const health = await fetch(`${server.url}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const { p1, code, token1 } = await createRoom(server.wsUrl, 7);
    expect(code).toMatch(/^[A-Z2-9]{4,16}$/);

    // Wrong token on resume is rejected.
    const wrong = await openClient(server.wsUrl);
    wrong.send(hello("resume", { roomCode: code, token: "not-a-token" }));
    const unauthorized = await waitForMessage(wrong, byType("error"));
    expect(unauthorized.code).toBe("unauthorized");
    wrong.close();

    // A connection that never said hello cannot act.
    const silent = await openClient(server.wsUrl);
    silent.send({
      type: "intent",
      v: V,
      intentId: "x",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    const firstError = await waitForMessage(silent, byType("error"));
    expect(firstError.code).toBe("unauthorized");
    silent.close();

    const { p2, token2 } = await joinRoom(server.wsUrl, code);

    // Room full for a third client without a token.
    const third = await openClient(server.wsUrl);
    third.send(hello("join", { roomCode: code, name: "Carol" }));
    const full = await waitForMessage(third, byType("error"));
    expect(full.code).toBe("room_full");
    third.close();

    await readyBoth(p1, p2);
    await driveToP1Main(p1, p2);

    // Each seat's decoded frames never carry the opponent's hidden hand ids.
    const p2State = latest(p2)!;
    const p2Hand = p2State.view.players.p2.hand;
    expect(p2Hand.length).toBeGreaterThan(0);
    const stripTokens = (messages: readonly ServerMessage[]) =>
      JSON.stringify(
        messages.map((message) =>
          message.type === "welcome" && message.token !== undefined
            ? { ...message, token: undefined }
            : message,
        ),
      );
    const p1Json = stripTokens(p1.messages);
    const p1Tokens = p1Json.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
    expect(p1Tokens.filter((token) => p2Hand.includes(token as never))).toEqual([]);
    const p2Json = stripTokens(p2.messages);
    const p1Hand = latest(p1)!.view.players.p1.hand;
    const p2Tokens = p2Json.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
    expect(p2Tokens.filter((token) => p1Hand.includes(token as never))).toEqual([]);
    // Tokens only appear in the welcome addressed to the owner (then used in resume).
    expect(p1Json).not.toContain(token2);
    expect(p2Json).not.toContain(token1);
    // Malformed JSON and protocol errors do not drop the connection or the server.
    const malformed = await openClient(server.wsUrl);
    malformed.ws.send("{not json");
    const invalid = await waitForMessage(malformed, byType("error"));
    expect(invalid.code).toBe("invalid_message");
    malformed.send({ type: "ping", v: V, nonce: 3 });
    const pong = await waitForMessage(malformed, byType("pong"));
    expect(pong.nonce).toBe(3);
    malformed.close();

    // Giant message: the server closes that socket and stays up for new clients.
    const giant = await openClient(server.wsUrl);
    giant.ws.send("x".repeat(100 * 1024));
    const closed = await giant.waitClose();
    expect([1006, 1009]).toContain(closed.code);
    const encore = await createRoom(server.wsUrl, 7);
    expect(encore.code).toMatch(/^[A-Z2-9]{4,16}$/);
    encore.p1.close();
    p1.close();
    p2.close();
  }, 30_000);

  it("serializes races, dedupes intent ids, closes replaced sockets with 4001 and resumes after five actions", async () => {
    const { p1, code, token1 } = await createRoom(server.wsUrl, 7);
    const { p2, token2 } = await joinRoom(server.wsUrl, code);

    // Room full for a third client without a token.
    const third = await openClient(server.wsUrl);
    third.send(hello("join", { roomCode: code, name: "Carol" }));
    const full = await waitForMessage(third, byType("error"));
    expect(full.code).toBe("room_full");
    third.close();

    await readyBoth(p1, p2);

    // Forged seat on an intent is rejected with seat_mismatch and changes nothing.
    const p1Pick = latest(p1)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
    const p2Pick = latest(p2)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
    const beforeForged = p1.messages.length;
    p1.send({
      type: "intent",
      v: V,
      intentId: "forged-seat",
      expectedSeq: 0,
      intent: { ...p1Pick, seat: "p2" },
    });
    const forgedRejected = await waitForMessage(
      p1,
      (message): message is MessageOf<"rejected"> =>
        message.type === "rejected" && message.intentId === "forged-seat",
      beforeForged,
    );
    expect(forgedRejected.code).toBe("seat_mismatch");
    expect(latest(p1)!.seq).toBe(0);

    // Race at seq 0: both seats pick a battlefield with expectedSeq 0.
    p1.send({ type: "intent", v: V, intentId: "race-p1", expectedSeq: 0, intent: p1Pick });
    p2.send({ type: "intent", v: V, intentId: "race-p2", expectedSeq: 0, intent: p2Pick });
    const loser = await waitFor(() => {
      const p1Rejected = p1.messages.find(
        (message) => message.type === "rejected" && message.intentId === "race-p1",
      );
      if (p1Rejected) return "p1" as const;
      const p2Rejected = p2.messages.find(
        (message) => message.type === "rejected" && message.intentId === "race-p2",
      );
      return p2Rejected ? ("p2" as const) : undefined;
    }, "race rejection");
    const winner = loser === "p1" ? p2 : p1;
    await waitFor(
      () => (latest(p1)?.seq === 1 && latest(p2)?.seq === 1 ? true : undefined),
      "both clients at seq 1",
    );
    expect(latest(winner)!.seq).toBe(1);
    const loserIntentId = loser === "p1" ? "race-p1" : "race-p2";
    const rejectedMessage = (loser === "p1" ? p1 : p2).messages.find(
      (message) => message.type === "rejected" && message.intentId === loserIntentId,
    )!;
    expect(rejectedMessage).toMatchObject({ type: "rejected", code: "stale_seq", seq: 1 });

    // Retry the rejected pick with the fresh seq.
    const loserClient = loser === "p1" ? p1 : p2;
    const loserPick = loser === "p1" ? p1Pick : p2Pick;
    const loserId = loser === "p1" ? "race-p1" : "race-p2";
    await sendIntentAndWait(loserClient, [p1, p2], latest(loserClient)!, loserPick, loserId);
    expect(latest(p1)!.seq).toBe(2);

    // Duplicate intentId: no state advance and no new broadcast.
    const p1Count = p1.messages.length;
    const p2Count = p2.messages.length;
    loserClient.send({
      type: "intent",
      v: V,
      intentId: loserId,
      expectedSeq: 1,
      intent: loserPick,
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(latest(p1)!.seq).toBe(2);
    expect(p1.messages).toHaveLength(p1Count);
    expect(p2.messages).toHaveLength(p2Count);

    await driveToP1Main(p1, p2);

    // Disconnect p2; p1 plays five actions alone.
    const p1CountBeforeDisconnect = p1.messages.length;
    p2.close();
    await waitForMessage(
      p1,
      (message) => message.type === "presence" && message.presence.seats.p2.connected === false,
      p1CountBeforeDisconnect,
    );
    const startSeq = latest(p1)!.seq;
    let counter = 0;
    for (let rune = 0; rune < 4; rune += 1) {
      const current = latest(p1)!;
      const pick = current.legal.find((intent) => intent.type === "activateRune")!;
      await sendIntentAndWait(p1, [p1], current, pick, `five-${counter++}`);
    }
    const beforeEnd = latest(p1)!;
    await sendIntentAndWait(
      p1,
      [p1],
      beforeEnd,
      beforeEnd.legal.find((intent) => intent.type === "endTurn")!,
      `five-${counter++}`,
    );
    const finalSeq = startSeq + 5;
    expect(latest(p1)!.seq).toBe(finalSeq);
    expect(latest(p1)!.view.turn.phase).toBe("ending");

    // Resume with the old token: snapshot carries the final seq and state.
    const resumed = await openClient(server.wsUrl);
    resumed.send(hello("resume", { roomCode: code, token: token2 }));
    const welcomeResumed = await waitForMessage(resumed, byType("welcome"));
    expect(welcomeResumed.seat).toBe("p2");
    expect(welcomeResumed.snapshot?.seq).toBe(finalSeq);
    expect(welcomeResumed.snapshot?.view.turn.phase).toBe("ending");
    expect(welcomeResumed.snapshot?.presence.seats.p2.connected).toBe(true);

    // A second socket with the same token replaces the first with close 4001.
    const replacement = await openClient(server.wsUrl);
    replacement.send(hello("resume", { roomCode: code, token: token2 }));
    const welcomeReplacement = await waitForMessage(replacement, byType("welcome"));
    expect(welcomeReplacement.snapshot?.seq).toBe(finalSeq);
    const replacedClose = await resumed.waitClose();
    expect(replacedClose).toEqual({ code: 4001, reason: "replaced" });
    const replacedCount = resumed.messages.length;

    // The match continues on the new socket; the old one gets no more states.
    const p1PassState = latest(p1)!;
    const p1Pass = p1PassState.legal.find((intent) => intent.type === "passPriority")!;
    await sendIntentAndWait(p1, [p1, replacement], p1PassState, p1Pass, "continue-p1");
    const p2State = latest(replacement)!;
    const p2Pass = p2State.legal.find((intent) => intent.type === "passPriority")!;
    await sendIntentAndWait(replacement, [p1, replacement], p2State, p2Pass, "continue-p2");
    expect(latest(replacement)!.seq).toBe(finalSeq + 2);
    expect(latest(replacement)!.view.turn.phase).toBe("main");
    expect(latest(replacement)!.view.turn.turnPlayer).toBe("p2");
    expect(resumed.messages).toHaveLength(replacedCount);
    expect(token1.length).toBeGreaterThan(32);
    p1.close();
    replacement.close();
    resumed.close();
  }, 40_000);
});

describe("sendServerMessage backpressure", () => {
  it("keeps the default backpressure budget above the server message limit", () => {
    expect(DEFAULT_MAX_BUFFERED_BYTES).toBeGreaterThan(MAX_SERVER_MESSAGE_BYTES);
  });

  it("terminates a slow socket instead of buffering past the limit", () => {
    const sent: string[] = [];
    let terminated = false;
    const slow: SendableSocket = {
      readyState: 1,
      bufferedAmount: 2_000,
      send(data) {
        sent.push(data);
      },
      terminate() {
        terminated = true;
      },
    };
    expect(sendServerMessage(slow, { type: "pong", v: V, nonce: 1, now: 1 }, 1_000)).toBe(false);
    expect(sent).toEqual([]);
    expect(terminated).toBe(true);

    const healthy: SendableSocket = {
      readyState: 1,
      bufferedAmount: 0,
      send(data) {
        sent.push(data);
      },
      terminate() {
        throw new Error("should not terminate");
      },
    };
    expect(sendServerMessage(healthy, { type: "pong", v: V, nonce: 2, now: 1 }, 1_000)).toBe(true);
    expect(sent).toEqual([JSON.stringify({ type: "pong", v: V, nonce: 2, now: 1 })]);
  });
});
