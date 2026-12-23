/**
 * Medição da #1315: 3 partidas de persona ao mesmo tempo no processo do
 * servidor online (RoomManager + QueueService em memória), com um jogador
 * virtual simples no outro assento disparando intents legais como um cliente.
 * Mede o tempo de CPU do processo e o maior bloqueio por jogada da persona.
 *
 * Uso: pnpm exec tsx scripts/bench/persona-cpu.ts
 */

import { performance } from "node:perf_hooks";
import type { IntentInput } from "@/lib/sim/engine";
import {
  PROTOCOL_VERSION,
  MemoryOnlineStore,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import { DEFAULT_PERSONA_SETTINGS, PERSONA_IDS } from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { PersonaActionSample } from "@/server/online/room-types";

const MATCHES = 3;
const V = PROTOCOL_VERSION;

interface VirtualPlayer extends RoomConnection {
  readonly sentSeqs: Set<number>;
}

function isStateMessage(
  message: ServerMessage,
): message is Extract<ServerMessage, { type: "state" }> {
  return message.type === "state";
}

function legalForSeat(legal: readonly IntentInput[]): IntentInput | null {
  return legal.find((intent) => intent.type !== "concede") ?? null;
}

async function main(): Promise<void> {
  const store = new MemoryOnlineStore({
    personaNicks: Object.fromEntries(PERSONA_IDS.map((id) => [id, id])),
  });
  const samples: PersonaActionSample[] = [];
  const manager = new RoomManager({
    store,
    sweepIntervalMs: 0,
    onError: (error) => console.error("room error", error),
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      maxConcurrentMatches: MATCHES,
      // Measurement of #1315 (human x persona); no background persona tables.
      tables: 0,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: 0,
      rematchRefuseRate: 0,
    },
    onPersonaAction: (sample) => samples.push(sample),
  });
  const queue = new QueueService(manager.runtime, {
    personaRandom: () => 0.5,
  });
  const humanByPlayer = new Map<string, { conn: VirtualPlayer; counter: number }>();
  let bytesSerialized = 0;
  let humansActive = false;
  const lastState = new Map<string, Extract<ServerMessage, { type: "state" }>>();

  const scheduleHumanAction = (
    conn: VirtualPlayer,
    message: Extract<ServerMessage, { type: "state" }>,
  ): void => {
    const intent = legalForSeat(message.legal);
    if (intent === null || conn.sentSeqs.has(message.seq)) return;
    const owner = humanByPlayer.get(conn.id);
    if (owner === undefined) return;
    conn.sentSeqs.add(message.seq);
    const messageToSend: ClientMessage = {
      type: "intent",
      v: V,
      intentId: `bench-${conn.id}-${owner.counter++}`,
      expectedSeq: message.seq,
      intent,
    };
    setTimeout(() => {
      void manager.handleMessage(conn, messageToSend).catch(() => {});
    }, 0);
  };

  const makePlayer = (id: string): VirtualPlayer => {
    const sentSeqs = new Set<number>();
    const conn: VirtualPlayer = {
      id,
      accountId: `bench-${id}`,
      sentSeqs,
      send(message: ServerMessage): void {
        // Include JSON serialization in the measured server work (ws does it on send).
        bytesSerialized += JSON.stringify(message).length;
        if (isStateMessage(message)) {
          lastState.set(id, message);
          if (humansActive) scheduleHumanAction(conn, message);
        }
      },
      close(): void {},
    };
    return conn;
  };

  const players = Array.from({ length: MATCHES }, (_, index) => {
    const conn = makePlayer(`p${index + 1}`);
    humanByPlayer.set(conn.id, { conn, counter: 0 });
    return conn;
  });

  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  for (const [index, player] of players.entries()) {
    await manager.handleMessage(player, {
      type: "queue",
      v: V,
      action: "join",
      name: `Bench ${index + 1}`,
      deck: { kind: "starter", id: index % 2 === 0 ? "annie" : "garen" },
      mode: "casual",
    });
    const want = index + 1;
    while (manager.runtime.roomsByCode.size < want) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }
  humansActive = true;
  for (const player of players) {
    const latest = lastState.get(player.id);
    if (latest !== undefined) scheduleHumanAction(player, latest);
  }

  const deadline = Date.now() + 90_000;
  let lastProgress = samples.length;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    await manager.drain();
    const personaRooms = [...manager.runtime.roomsByCode.values()].filter(
      (room) => manager.runtime.personaSeats(room).length > 0,
    );
    if (
      personaRooms.length === MATCHES &&
      personaRooms.every((room) => room.status === "finished")
    ) {
      break;
    }
    // Safety: if a match stalls on a human-only decision, concede that human
    // so the measurement still reports the persona plays that happened.
    if (samples.length === lastProgress && Date.now() > deadline - 30_000) {
      for (const [id, entry] of humanByPlayer) {
        const binding = manager.runtime.bindingOf(entry.conn);
        if (binding === undefined || binding.room.status !== "playing") continue;
        const seq = binding.room.session?.seq ?? 0;
        const key = `concede-${id}`;
        if (entry.conn.sentSeqs.has(seq)) continue;
        entry.conn.sentSeqs.add(seq);
        await manager.handleMessage(entry.conn, {
          type: "intent",
          v: V,
          intentId: key,
          expectedSeq: seq,
          intent: { type: "concede", seat: binding.seat },
        });
      }
      break;
    }
    lastProgress = samples.length;
  }
  const wallMs = performance.now() - wallStart;
  const cpu = process.cpuUsage(cpuStart);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const personaRooms = [...manager.runtime.roomsByCode.values()].filter(
    (room) => manager.runtime.personaSeats(room).length > 0,
  );
  queue.close();
  const blockTimes = samples.map((sample) => sample.blockMs).sort((a, b) => a - b);
  const thinkTimes = samples.map((sample) => sample.thinkMs).sort((a, b) => a - b);
  const cpuTimes = samples.map((sample) => sample.cpuMs).sort((a, b) => a - b);
  const p95 = blockTimes.length === 0 ? 0 : blockTimes[Math.ceil(blockTimes.length * 0.95) - 1]!;
  const totalBlock = blockTimes.reduce((sum, value) => sum + value, 0);
  const totalPersonaCpu = cpuTimes.reduce((sum, value) => sum + value, 0);
  const report = {
    matchesRequested: MATCHES,
    personaMatches: personaRooms.length,
    finished: personaRooms.filter((room) => room.status === "finished").length,
    personaMoves: samples.length,
    wallMs: Math.round(wallMs),
    processCpuMs: Math.round(cpuMs),
    avgCpuMsPerPersonaMove:
      samples.length === 0 ? 0 : Math.round((totalPersonaCpu / samples.length) * 1000) / 1000,
    maxCpuMsPerPersonaMove: Math.round((cpuTimes.at(-1) ?? 0) * 1000) / 1000,
    avgBlockMs: samples.length === 0 ? 0 : Math.round((totalBlock / samples.length) * 1000) / 1000,
    p95BlockMs: Math.round(p95 * 1000) / 1000,
    maxBlockMs: Math.round((blockTimes.at(-1) ?? 0) * 1000) / 1000,
    avgThinkMs:
      samples.length === 0
        ? 0
        : Math.round((thinkTimes.reduce((sum, value) => sum + value, 0) / samples.length) * 1000) /
          1000,
    maxThinkMs: Math.round((thinkTimes.at(-1) ?? 0) * 1000) / 1000,
    maxOptionCount: samples.reduce((max, sample) => Math.max(max, sample.optionCount), 0),
    slowestMoves: [...samples]
      .sort((a, b) => b.blockMs - a.blockMs)
      .slice(0, 5)
      .map((sample) => ({
        blockMs: Math.round(sample.blockMs * 1000) / 1000,
        thinkMs: Math.round(sample.thinkMs * 1000) / 1000,
        cpuMs: Math.round(sample.cpuMs * 1000) / 1000,
        optionCount: sample.optionCount,
        delayMs: sample.delayMs,
        seq: sample.seq,
        personaId: sample.personaId,
      })),
    bytesSerialized,
  };
  console.log(JSON.stringify(report, null, 2));
  if (samples.length === 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
