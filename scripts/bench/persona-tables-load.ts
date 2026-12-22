/**
 * Medição da #1317: processo do servidor online (RoomManager + QueueService
 * em memória, o mesmo runtime do `main.ts`) com 2 mesas de personas
 * (persona x persona) e 1 partida entre pessoas (humano x humano) ao mesmo
 * tempo. Mede CPU e memória do processo durante uma janela fixa, garantindo
 * que os dois tipos de partida estão `playing` nas amostras.
 *
 * #1318: as personas jogam com o planejador de turno em fatias; o relatório
 * traz o atraso do event loop (`monitorEventLoopDelay`, que inclui o
 * intervalo de amostragem de 5 ms) e o tempo de busca por jogada.
 *
 * Uso:
 *   nice -n 10 taskset -c 0 pnpm exec tsx scripts/bench/persona-tables-load.ts --seconds=60
 *   ... --turn-scale=0.05 (mesas mais rápidas para estressar CPU)
 *   ... --player=heuristic (controle: o jogador das personas da #1317)
 *
 * O relatório sai em JSON no stdout (RSS/VmHWM em MiB, CPU em ms e % de 1 CPU).
 */

import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import { DEFAULT_PERSONA_SETTINGS, heuristicPersonaPlayer } from "@/server/online/personas";
import { SearchQueue, type SearchOutcome } from "@/server/online/search-queue";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { PersonaActionSample } from "@/server/online/room-types";

const V = PROTOCOL_VERSION;
const args = process.argv.slice(2);
const { values } = parseArgs({
  args: args[0] === "--" ? args.slice(1) : args,
  options: {
    seconds: { type: "string", default: "60" },
    "turn-scale": { type: "string", default: "1" },
    "human-delay-ms": { type: "string", default: "700" },
    player: { type: "string", default: "planner" },
  },
});
const seconds = Math.max(1, Number(values.seconds));
const turnScale = Math.max(0, Number(values["turn-scale"]));
const humanDelayMs = Math.max(0, Number(values["human-delay-ms"]));
if (![seconds, turnScale, humanDelayMs].every(Number.isFinite)) {
  throw new Error("numeric options must be finite");
}

if (values.player !== "planner" && values.player !== "heuristic") {
  throw new Error("--player must be planner or heuristic");
}

/** A fila de busca do servidor, guardando a fatia mais longa de cada busca. */
class RecordingSearchQueue extends SearchQueue {
  readonly maxSlices: number[] = [];

  override async run<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean = () => false,
  ): Promise<SearchOutcome<T> | null> {
    const outcome = await super.run(start, isCancelled);
    if (outcome !== null) this.maxSlices.push(outcome.maxSliceMs);
    return outcome;
  }
}

interface BenchState {
  readonly seq: number;
  readonly legal: readonly IntentInput[];
  readonly view: GameState;
}

interface HumanSeat extends RoomConnection {
  latest: BenchState | null;
  lastSentSeq: number;
  sentCount: number;
  timer: ReturnType<typeof setTimeout> | null;
  counter: number;
}

function readProcStatus(): { rssKb: number; hwmKb: number } {
  const text = readFileSync("/proc/self/status", "utf8");
  const value = (name: string): number => {
    const match = new RegExp(`^${name}:\\s+(\\d+)\\s+kB`, "m").exec(text);
    return match === null ? 0 : Number(match[1]);
  };
  return { rssKb: value("VmRSS"), hwmKb: value("VmHWM") };
}

async function main(): Promise<void> {
  const store = new MemoryOnlineStore();
  const samples: PersonaActionSample[] = [];
  const search = new RecordingSearchQueue();
  const manager = new RoomManager({
    store,
    sweepIntervalMs: 0,
    onError: (error) => console.error("room error", error),
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      maxConcurrentMatches: 3,
      tables: 2,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: turnScale,
      rematchRefuseRate: 0,
    },
    onPersonaAction: (sample) => samples.push(sample),
    personaSearch: search,
    ...(values.player === "heuristic" ? { personaPlayer: heuristicPersonaPlayer } : {}),
    logger: {
      info: () => {},
      warn: (event, fields) => {
        if (event.includes("failed") || event.includes("rejected")) {
          console.error(event, fields);
        }
      },
      error: () => {},
    },
  });
  const queue = new QueueService(manager.runtime, {
    personaRandom: () => 0.5,
  });

  const humanSeats = new Set<HumanSeat>();
  let humanGeneration = 0;

  const scheduleHumanAction = (seat: HumanSeat): void => {
    if (seat.timer !== null) return;
    seat.timer = setTimeout(() => {
      seat.timer = null;
      const message = seat.latest;
      if (message === null || message.seq === seat.lastSentSeq) return;
      const binding = manager.runtime.bindingOf(seat);
      if (binding === undefined || binding.room.status !== "playing") return;
      const intent: IntentInput | undefined = message.legal.find(
        (candidate) => candidate.type !== "concede",
      );
      if (intent === undefined) return;
      seat.lastSentSeq = message.seq;
      seat.sentCount += 1;
      const outbound: ClientMessage = {
        type: "intent",
        v: V,
        intentId: `bench-${seat.id}-${seat.counter++}`,
        expectedSeq: message.seq,
        intent,
      };
      void manager.handleMessage(seat, outbound).catch(() => {});
    }, humanDelayMs);
  };

  const makeHumanSeat = (generation: number, index: number): HumanSeat => {
    const id = `human-${generation}-${index}`;
    const seat: HumanSeat = {
      id,
      accountId: `bench-${id}`,
      latest: null,
      lastSentSeq: -1,
      sentCount: 0,
      timer: null,
      counter: 0,
      send(message: ServerMessage): void {
        if (message.type === "state") {
          seat.latest = { seq: message.seq, legal: message.legal, view: message.view };
        } else if (message.type === "matchStart") {
          seat.latest = {
            seq: message.snapshot.seq,
            legal: message.snapshot.legal,
            view: message.snapshot.view,
          };
        } else {
          return;
        }
        if (seat.latest.view.status.kind === "finished") {
          if (generation === humanGeneration) void startHumanPair();
          return;
        }
        scheduleHumanAction(seat);
      },
      close(): void {},
    };
    humanSeats.add(seat);
    return seat;
  };

  const startHumanPair = async (): Promise<void> => {
    humanGeneration += 1;
    const generation = humanGeneration;
    const first = makeHumanSeat(generation, 1);
    const second = makeHumanSeat(generation, 2);
    for (const [index, seat] of [first, second].entries()) {
      await manager.handleMessage(seat, {
        type: "queue",
        v: V,
        action: "join",
        name: `Bench ${index + 1}`,
        deck: { kind: "starter", id: index === 0 ? "annie" : "garen" },
        mode: "casual",
      });
    }
  };

  const tableRooms = () =>
    [...manager.runtime.roomsByCode.values()].filter(
      (room) =>
        room.status === "playing" &&
        room.seats.p1?.personaId !== undefined &&
        room.seats.p2?.personaId !== undefined,
    );
  const humanRooms = () =>
    [...manager.runtime.roomsByCode.values()].filter(
      (room) =>
        room.status === "playing" &&
        room.seats.p1?.personaId === undefined &&
        room.seats.p2?.personaId === undefined,
    );

  await startHumanPair();
  const setupDeadline = Date.now() + 20_000;
  while (Date.now() < setupDeadline && (tableRooms().length !== 2 || humanRooms().length !== 1)) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await manager.drain();
  }
  const initialTables = tableRooms().length;
  const initialHuman = humanRooms().length;
  if (initialTables !== 2 || initialHuman < 1) {
    queue.close();
    throw new Error(`load setup failed: tables=${initialTables} humanMatches=${initialHuman}`);
  }

  const loopDelay = monitorEventLoopDelay({ resolution: 5 });
  samples.length = 0;
  search.maxSlices.length = 0;
  loopDelay.enable();
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  let peakRssMiB = 0;
  let peakHwmMiB = 0;
  let minTables = Infinity;
  let maxTables = 0;
  let minHuman = Infinity;
  let maxHuman = 0;
  const deadline = wallStart + seconds * 1_000;
  let nextSample = wallStart;
  while (performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const now = performance.now();
    if (now >= nextSample) {
      nextSample = now + 100;
      const tables = tableRooms().length;
      const humans = humanRooms().length;
      minTables = Math.min(minTables, tables);
      maxTables = Math.max(maxTables, tables);
      minHuman = Math.min(minHuman, humans);
      maxHuman = Math.max(maxHuman, humans);
      const memory = process.memoryUsage();
      const proc = readProcStatus();
      peakRssMiB = Math.max(peakRssMiB, memory.rss / (1024 * 1024));
      peakHwmMiB = Math.max(peakHwmMiB, proc.hwmKb / 1024);
      if (humans === 0 && manager.runtime.roomsByCode.size > 0) {
        // A human match just finished: start the next one while the window runs.
        void startHumanPair();
      }
    }
  }
  loopDelay.disable();
  const wallMs = performance.now() - wallStart;
  const cpu = process.cpuUsage(cpuStart);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const memory = process.memoryUsage();
  const proc = readProcStatus();
  peakRssMiB = Math.max(peakRssMiB, memory.rss / (1024 * 1024));
  peakHwmMiB = Math.max(peakHwmMiB, proc.hwmKb / 1024);

  for (const seat of humanSeats) {
    if (seat.timer !== null) clearTimeout(seat.timer);
  }
  queue.close();

  const personaMoves = samples.length;
  const percentile = (values: readonly number[], q: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length === 0 ? 0 : sorted[Math.ceil(sorted.length * q) - 1]!;
  };
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const blocks = samples.map((sample) => sample.blockMs);
  const thinks = samples.map((sample) => sample.thinkMs);
  const report = {
    config: {
      seconds,
      turnScale,
      humanDelayMs,
      player: values.player,
      nodeEnv: process.env.NODE_ENV ?? "development",
      personaTables: 2,
      humanMatches: 1,
    },
    window: {
      wallMs: Math.round(wallMs),
      processCpuMs: Math.round(cpuMs),
      cpuPercentOfOneCore: Math.round((cpuMs / wallMs) * 10000) / 100,
      personaMoves,
      personaMoveP95BlockMs: round(percentile(blocks, 0.95)),
      personaMoveMaxBlockMs: round(percentile(blocks, 1)),
      personaSearchP50Ms: round(percentile(thinks, 0.5)),
      personaSearchP95Ms: round(percentile(thinks, 0.95)),
      personaSearchMaxMs: round(percentile(thinks, 1)),
      personaSliceP95Ms: round(percentile(search.maxSlices, 0.95)),
      personaSliceMaxMs: round(percentile(search.maxSlices, 1)),
      eventLoopDelayP50Ms: round(loopDelay.percentile(50) / 1e6),
      eventLoopDelayP99Ms: round(loopDelay.percentile(99) / 1e6),
      eventLoopDelayMaxMs: round(loopDelay.max / 1e6),
      personaTablesMin: minTables,
      personaTablesMax: maxTables,
      humanMatchesMin: minHuman,
      humanMatchesMax: maxHuman,
      humanActionsSent: [...humanSeats].reduce((sum, seat) => sum + seat.sentCount, 0),
    },
    memory: {
      rssMiB: Math.round((memory.rss / (1024 * 1024)) * 10) / 10,
      peakRssMiB: Math.round(peakRssMiB * 10) / 10,
      vmHwmMiB: Math.round((proc.hwmKb / 1024) * 10) / 10,
      heapUsedMiB: Math.round((memory.heapUsed / (1024 * 1024)) * 10) / 10,
      externalMiB: Math.round((memory.external / (1024 * 1024)) * 10) / 10,
      peakVmHwmMiB: Math.round(peakHwmMiB * 10) / 10,
    },
    playingRoomsAtEnd: (await store.listPlayingRooms()).length,
  };
  console.log(JSON.stringify(report, null, 2));
  if (minTables < 2 || minHuman < 1 || personaMoves === 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
