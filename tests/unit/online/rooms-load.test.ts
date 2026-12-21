import os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { GameState, IntentInput, Seat } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  parseServerMessage,
  type ClientMessage,
  type MatchSnapshot,
  type Role,
  type ServerMessage,
} from "@/lib/sim/online";
import { startOnlineServer, type RunningOnlineServer } from "@/server/online/server";

const V = 1 as const;
const ROOMS = 10;
const ACTIONS = 40;
const SPECTATORS_PER_ROOM = 3;

// Wall-clock budgets from #945 apply to an idle core. Shared CI/dev hosts can
// be oversubscribed (including by parallel Vitest workers in the same run), so
// scale by the run queue at assertion time instead of hiding an event-loop
// stall: a stalled server still misses the widened budget by seconds, and the
// deterministic queue tests above cover the yield ordering without wall clock.
function loadScale(): number {
  const parallelism = Math.max(1, os.availableParallelism?.() ?? os.cpus().length);
  return Math.max(1, os.loadavg()[0]! / parallelism);
}

function clientTimeout(baseMs: number): number {
  return baseMs * Math.max(1, Math.min(4, loadScale()));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function p95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return sorted[index]!;
}

function pickIntent(legal: readonly IntentInput[]): IntentInput | null {
  const usable = legal.filter((intent) => intent.type !== "concede");
  if (usable.length === 0) return null;
  const byType = (type: IntentInput["type"]) => usable.find((intent) => intent.type === type);
  for (const type of ["decide", "chooseBattlefield", "chooseTurnOrder", "startGame"] as const) {
    const intent = byType(type);
    if (intent !== undefined) return intent;
  }
  const keep = usable.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0);
  if (keep !== undefined) return keep;
  const mulligan = byType("mulligan");
  if (mulligan !== undefined) return mulligan;
  for (const type of [
    "playCard",
    "activateAbility",
    "standardMove",
    "hide",
    "activateRune",
    "passPriority",
    "passFocus",
    "endTurn",
  ] as const) {
    const intent = byType(type);
    if (intent !== undefined) return intent;
  }
  return usable[0] ?? null;
}

interface Latest {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
}

interface LoadRoom {
  readonly code: string;
  readonly p1: LoadClient;
  readonly p2: LoadClient;
  matchId: string;
  target: number;
  readonly sentAt: Map<string, number>;
  readonly latencies: number[];
  readonly latencySeen: Set<string>;
}

interface Waiter {
  readonly predicate: (message: ServerMessage) => boolean;
  readonly resolve: (message: ServerMessage) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

class LoadClient {
  readonly messages: ServerMessage[] = [];
  readonly id: string;
  readonly wsUrl: string;
  private readonly ws: WebSocket;
  private readonly waiters: Waiter[] = [];
  seat: Seat | undefined;
  token: string | undefined;
  roomCode: string | undefined;
  matchId: string | undefined;
  seq = -1;
  latest: Latest | null = null;
  auto = false;
  role: Role | undefined;
  private readonly acted = new Set<string>();
  private intentCounter = 0;
  room: LoadRoom | undefined;

  constructor(id: string, wsUrl: string) {
    this.id = id;
    this.wsUrl = wsUrl;
    this.ws = new WebSocket(wsUrl, { perMessageDeflate: false });
    this.ws.on("message", (data) => {
      const raw = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
      const parsed = parseServerMessage(raw);
      if (!parsed.ok) return;
      this.onMessage(parsed.message);
    });
    this.ws.on("error", () => {
      // Connection failures surface through connect/waitFor timeouts.
    });
  }

  connect(timeoutMs = 2_000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`connect timeout ${this.id}`)), timeoutMs);
      this.ws.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      this.ws.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  send(message: ClientMessage): boolean {
    if (this.ws.readyState !== WebSocket.OPEN) return false;
    const outgoing =
      (message.type === "hello" || message.type === "queue") && message.authToken === undefined
        ? { ...message, authToken: "test-token" }
        : message;
    this.ws.send(JSON.stringify(outgoing));
    return true;
  }

  waitFor(
    predicate: (message: ServerMessage) => boolean,
    label: string,
    timeoutMs = 2_000,
  ): Promise<ServerMessage> {
    const existing = this.messages.find(predicate);
    if (existing !== undefined) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0) this.waiters.splice(index, 1);
          reject(new Error(`timeout waiting for ${label} on ${this.id}`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  async hello(
    action: "create" | "join" | "resume" | "spectate",
    extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
    timeoutMs = 2_000,
  ): Promise<
    Extract<ServerMessage, { type: "welcome" }> | Extract<ServerMessage, { type: "error" }>
  > {
    this.send({ type: "hello", v: V, action, ...extra });
    const message = await this.waitFor(
      (candidate) => candidate.type === "welcome" || candidate.type === "error",
      `hello ${action}`,
      timeoutMs,
    );
    return message as
      Extract<ServerMessage, { type: "welcome" }> | Extract<ServerMessage, { type: "error" }>;
  }

  async ping(nonce: number, timeoutMs = 1_000): Promise<number> {
    const started = performance.now();
    this.send({ type: "ping", v: V, nonce });
    await this.waitFor(
      (message) => message.type === "pong" && message.nonce === nonce,
      "pong",
      timeoutMs,
    );
    return performance.now() - started;
  }

  kick(): void {
    this.maybeAct();
  }

  close(): void {
    try {
      this.ws.close(1000, "test done");
    } catch {
      this.ws.terminate();
    }
  }

  private onMessage(message: ServerMessage): void {
    this.messages.push(message);
    if (message.type === "welcome") {
      this.role = message.role;
      if (message.seat !== undefined) this.seat = message.seat;
      if (message.token !== undefined) this.token = message.token;
      this.roomCode = message.roomCode;
      if (message.snapshot !== undefined) this.acceptSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      this.acceptSnapshot(message.snapshot);
    } else if (message.type === "state") {
      if (this.matchId !== message.matchId) {
        this.matchId = message.matchId;
        this.seq = -1;
      }
      if (message.seq <= this.seq) return;
      this.seq = message.seq;
      this.latest = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
      };
      this.recordLatency(message.matchId, message.seq);
      this.maybeAct();
    } else if (message.type === "rejected") {
      this.kick();
    }
    for (const waiter of [...this.waiters]) {
      if (!waiter.predicate(message)) continue;
      const index = this.waiters.indexOf(waiter);
      if (index >= 0) this.waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    }
  }

  private acceptSnapshot(snapshot: MatchSnapshot): void {
    if (this.matchId !== snapshot.matchId) {
      this.matchId = snapshot.matchId;
      this.seq = -1;
    }
    if (snapshot.seq <= this.seq) return;
    this.seq = snapshot.seq;
    this.latest = {
      matchId: snapshot.matchId,
      seq: snapshot.seq,
      view: snapshot.view,
      legal: snapshot.legal,
    };
    this.recordLatency(snapshot.matchId, snapshot.seq);
    this.maybeAct();
  }

  private recordLatency(matchId: string, seq: number): void {
    const room = this.room;
    if (room === undefined) return;
    const key = `${matchId}:${seq}`;
    const sent = room.sentAt.get(key);
    if (sent === undefined || room.latencySeen.has(key)) return;
    room.latencySeen.add(key);
    room.latencies.push(performance.now() - sent);
  }

  private maybeAct(): void {
    const room = this.room;
    const latest = this.latest;
    if (!this.auto || room === undefined || latest === null) return;
    if (this.role !== "player" || this.seat === undefined) return;
    if (latest.view.status.kind === "finished") return;
    if (latest.seq >= room.target) return;
    const key = `${latest.matchId}:${latest.seq}`;
    if (this.acted.has(key)) return;
    const intent = pickIntent(latest.legal);
    if (intent === null) return;
    this.acted.add(key);
    const nextKey = `${latest.matchId}:${latest.seq + 1}`;
    if (!room.sentAt.has(nextKey)) room.sentAt.set(nextKey, performance.now());
    this.intentCounter += 1;
    this.send({
      type: "intent",
      v: V,
      intentId: `${this.id}-${this.intentCounter}`,
      expectedSeq: latest.seq,
      intent: { ...intent, seat: this.seat, expectedSeq: latest.seq },
    });
  }
}

async function createReadyRoom(wsUrl: string, index: number, target: number): Promise<LoadRoom> {
  const p1 = new LoadClient(`room-${index}-p1`, wsUrl);
  await p1.connect(clientTimeout(2_000));
  const welcome1 = await p1.hello(
    "create",
    { name: `P1-${index}`, seed: 100 + index },
    clientTimeout(2_000),
  );
  if (welcome1.type !== "welcome") throw new Error(`create failed: ${JSON.stringify(welcome1)}`);
  p1.seat = "p1";
  p1.roomCode = welcome1.roomCode;
  const p2 = new LoadClient(`room-${index}-p2`, wsUrl);
  await p2.connect(clientTimeout(2_000));
  const welcome2 = await p2.hello(
    "join",
    { roomCode: welcome1.roomCode, name: `P2-${index}` },
    clientTimeout(2_000),
  );
  if (welcome2.type !== "welcome") throw new Error(`join failed: ${JSON.stringify(welcome2)}`);
  p2.seat = "p2";
  p2.roomCode = welcome1.roomCode;
  const starts = [
    p1.waitFor((message) => message.type === "matchStart", "matchStart p1", clientTimeout(5_000)),
    p2.waitFor((message) => message.type === "matchStart", "matchStart p2", clientTimeout(5_000)),
  ];
  p1.send({ type: "ready", v: V, ready: true });
  p2.send({ type: "ready", v: V, ready: true });
  const [start1] = await Promise.all(starts);
  if (start1?.type !== "matchStart") throw new Error("missing matchStart");
  const room: LoadRoom = {
    code: welcome1.roomCode,
    p1,
    p2,
    matchId: start1.snapshot.matchId,
    target,
    sentAt: new Map(),
    latencies: [],
    latencySeen: new Set(),
  };
  p1.room = room;
  p2.room = room;
  return room;
}

async function waitUntil(
  predicate: () => boolean,
  label: string,
  timeoutMs: number,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(10);
  }
}

describe("online load fairness (#945)", () => {
  let server: RunningOnlineServer | null = null;

  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it("serves 10 rooms x 40 intents with low action latency, canary pings and spectator handshakes", async () => {
    const store = new MemoryOnlineStore();
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: `acct-${Math.random()}`, email: null, beta: true } : null,
      port: 0,
      store,
      handshakeTimeoutMs: 5_000,
      heartbeatIntervalMs: 0,
      actionTimeoutMs: 600_000,
      disconnectGraceMs: 600_000,
      rateLimit: { maxMessages: 600, windowMs: 1000 },
    });
    const wsUrl = server.wsUrl;

    const rooms = await Promise.all(
      Array.from({ length: ROOMS }, (_, index) => createReadyRoom(wsUrl, index, ACTIONS)),
    );

    const pinger = new LoadClient("canary", wsUrl);
    await pinger.connect(clientTimeout(5_000));
    const canaryRtts: number[] = [];
    let canaryStop = false;
    const canaryLoop = (async () => {
      let nonce = 1;
      while (!canaryStop) {
        const started = performance.now();
        try {
          await pinger.ping(nonce, clientTimeout(5_000));
        } catch {
          // Keep the failed RTT so a server stall still shows up in p95.
        }
        canaryRtts.push(performance.now() - started);
        nonce += 1;
        await sleep(10);
      }
    })();

    const spectatorFailures: string[] = [];
    const spectatorJobs = rooms.flatMap((room, roomIndex) =>
      Array.from({ length: SPECTATORS_PER_ROOM }, async (_, spectatorIndex) => {
        const spectator = new LoadClient(`room-${roomIndex}-spec-${spectatorIndex}`, wsUrl);
        try {
          await spectator.connect(clientTimeout(5_000));
          const welcome = await spectator.hello(
            "spectate",
            { roomCode: room.code },
            clientTimeout(5_000),
          );
          if (welcome.type !== "welcome") {
            spectatorFailures.push(`room ${roomIndex} spec ${spectatorIndex}: ${welcome.code}`);
          }
        } catch (error) {
          spectatorFailures.push(
            `room ${roomIndex} spec ${spectatorIndex}: ${error instanceof Error ? error.message : String(error)}`,
          );
        } finally {
          spectator.close();
        }
      }),
    );

    const loadStarted = performance.now();
    for (const room of rooms) {
      room.p1.auto = true;
      room.p2.auto = true;
      room.p1.kick();
      room.p2.kick();
    }
    await Promise.all(
      rooms.map((room, index) =>
        waitUntil(
          () => (room.p1.latest?.seq ?? -1) >= ACTIONS && (room.p2.latest?.seq ?? -1) >= ACTIONS,
          `room ${index} reaching seq ${ACTIONS}`,
          60_000,
        ),
      ),
    );
    const loadMs = performance.now() - loadStarted;
    canaryStop = true;
    await canaryLoop;
    await Promise.all(spectatorJobs);
    pinger.close();
    for (const room of rooms) {
      room.p1.close();
      room.p2.close();
    }

    const latencies = rooms.flatMap((room) => room.latencies);
    const actionP95 = p95(latencies);
    const canaryP95 = p95(canaryRtts);
    const scale = loadScale();
    // In-process client + server share the Vitest worker, so the end-to-end
    // action budget keeps 2x headroom over the dedicated-server 250 ms target;
    // the old global queue was multiple seconds even with headroom.
    const actionBudget = 250 * scale * 2;
    const canaryBudget = Math.max(2_500, 100 * scale);

    expect(spectatorFailures).toEqual([]);
    expect(latencies.length).toBeGreaterThanOrEqual(ROOMS * (ACTIONS - 1));
    expect(actionP95).toBeLessThanOrEqual(actionBudget);
    expect(canaryP95).toBeLessThanOrEqual(canaryBudget);
    expect(loadMs).toBeLessThan(Math.max(30_000, 30_000 * scale));
  }, 90_000);
});
