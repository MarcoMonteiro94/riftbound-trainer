/**
 * Medição da #1317/#1356: processo do servidor online (RoomManager + QueueService
 * em memória, o mesmo runtime do `main.ts`) com 2 mesas de personas
 * (persona x persona) e 1 partida entre pessoas (humano x humano) ao mesmo
 * tempo. Mede CPU e memória do processo durante uma janela fixa, garantindo
 * que os dois tipos de partida estão `playing` nas amostras.
 *
 * #1318: as personas jogam com o planejador de turno em fatias; o relatório
 * traz o atraso do event loop (`monitorEventLoopDelay`, que inclui o
 * intervalo de amostragem de 5 ms) e o tempo de busca por jogada.
 *
 * #1356: o motor precisa rodar empacotado, como no deploy (com
 * `NODE_ENV=production` o `tsx` carrega o build de produção do Immer e o
 * `readable` do engine devolve estado velho, #1359). Empacote com as opções do
 * `build-online.ts` e rode o .cjs com `node`:
 *
 *   pnpm exec esbuild scripts/bench/persona-tables-load.ts --bundle \
 *     --platform=node --format=cjs --target=node22 --alias:@=./src \
 *     --outfile=dist/persona-bench.cjs
 *   NODE_ENV=production nice -n 10 taskset -c 0 node dist/persona-bench.cjs
 *
 * A cota da Fly (`shared-cpu-1x`: 5 ms a cada 80 ms, saldo esgotado) vem de um
 * container: `scripts/bench/persona-fly-quota.sh`.
 *
 * Opções:
 *   --seconds=60            janela medida
 *   --turn-scale=1          < 1 acelera o ritmo das personas
 *   --player=planner        ou heuristic (jogador das partidas com pessoa e mesas)
 *   --tables=2              mesas persona x persona (0: pausadas)
 *   --table-player=same     ou planner | heuristic: jogador só das mesas
 *   --table-budget=N        orçamento do planejador nas mesas (padrão 120)
 *   --pause-tables=1        mesas param com pessoa jogando (0: desliga)
 *   --persona-matches=0     partidas pessoa x persona além da entre pessoas
 *   --planner=off|people|all  o `ONLINE_PERSONA_PLANNER` do servidor (#1501); troca
 *                           --player e --table-player
 *   --planner-budget=240    orçamento contra pessoa
 *   --max-searches=2        buscas caras ao mesmo tempo
 *   --settle-ms=0           espera depois do setup (para o host aplicar a cota)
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
import {
  DEFAULT_PERSONA_SETTINGS,
  heuristicPersonaPlayer,
  openPersonaBrain,
  plannerPersonaPlayer,
  type PersonaPlayer,
  PERSONA_IDS,
} from "@/server/online/personas";
import { loadOnlineConfig, serverPersonaPlayer } from "@/server/online/config";
import {
  SearchQueue,
  type SearchOutcome,
  type SearchRunOptions,
} from "@/server/online/search-queue";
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
    tables: { type: "string", default: "2" },
    "table-player": { type: "string", default: "same" },
    "table-budget": { type: "string" },
    "persona-matches": { type: "string", default: "0" },
    "pause-tables": { type: "string", default: "1" },
    "settle-ms": { type: "string", default: "0" },
    planner: { type: "string" },
    "planner-budget": { type: "string", default: "240" },
    "max-searches": { type: "string", default: "2" },
  },
});
const seconds = Math.max(1, Number(values.seconds));
const turnScale = Math.max(0, Number(values["turn-scale"]));
const humanDelayMs = Math.max(0, Number(values["human-delay-ms"]));
const tables = Math.max(0, Math.trunc(Number(values.tables)));
const personaMatches = Math.max(0, Math.trunc(Number(values["persona-matches"])));
const settleMs = Math.max(0, Number(values["settle-ms"]));
const pauseTables = values["pause-tables"] !== "0";
const tableBudget =
  values["table-budget"] === undefined ? undefined : Number(values["table-budget"]);
const tablePlayer = values["table-player"] === "same" ? values.player : values["table-player"];
if (![seconds, turnScale, humanDelayMs, tables, personaMatches, settleMs].every(Number.isFinite)) {
  throw new Error("numeric options must be finite");
}

for (const player of [values.player, tablePlayer]) {
  if (player !== "planner" && player !== "heuristic") {
    throw new Error("--player and --table-player must be planner or heuristic");
  }
}

const playerNamed = (name: string | undefined): PersonaPlayer =>
  name === "heuristic" ? heuristicPersonaPlayer : plannerPersonaPlayer;

const plannerConfig =
  values.planner === undefined
    ? null
    : loadOnlineConfig({
        ONLINE_PERSONA_PLANNER: values.planner,
        ONLINE_PERSONA_PLANNER_BUDGET: values["planner-budget"],
        ONLINE_PERSONA_MAX_SEARCHES: values["max-searches"],
      });

/** A fila de busca do servidor, guardando a fatia mais longa de cada busca. */
class RecordingSearchQueue extends SearchQueue {
  readonly maxSlices: number[] = [];

  override async run<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean = () => false,
    options: SearchRunOptions = {},
  ): Promise<SearchOutcome<T> | null> {
    const outcome = await super.run(start, isCancelled, options);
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
  /** When the last intent was sent, to time the server's answer. */
  sentAt: number | null;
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
  const store = new MemoryOnlineStore({
    personaNicks: Object.fromEntries(PERSONA_IDS.map((id) => [id, id])),
  });
  const samples: PersonaActionSample[] = [];
  const search = new RecordingSearchQueue(
    plannerConfig === null ? {} : { maxHeavy: plannerConfig.personaMaxSearches },
  );
  let searchDeadlines = 0;
  let searchTimeLimits = 0;
  const searchDrops: Record<string, number> = {};
  const humanLatencies: number[] = [];
  const versusPersonaLatencies: number[] = [];
  // Mesas e partidas com pessoa podem ter jogadores diferentes: quem decide é a
  // sala em que a partida está.
  const isTableMatch = (matchId: string): boolean =>
    [...manager.runtime.roomsByCode.values()].some(
      (room) =>
        room.session?.matchId === matchId &&
        room.seats.p1?.personaId !== undefined &&
        room.seats.p2?.personaId !== undefined,
    );
  const benchPlayer: PersonaPlayer = {
    name: `bench:${values.player}:${tablePlayer}`,
    choose: (input, persona) => playerNamed(values.player).choose(input, persona),
    open: (persona, context) => {
      const table = isTableMatch(context.matchId);
      return openPersonaBrain(playerNamed(table ? tablePlayer : values.player), persona, {
        ...context,
        ...(table && tableBudget !== undefined ? { budget: tableBudget } : {}),
      });
    },
  };
  const personaPlayer = plannerConfig === null ? benchPlayer : serverPersonaPlayer(plannerConfig);
  const manager = new RoomManager({
    store,
    sweepIntervalMs: 0,
    onError: (error) => console.error("room error", error),
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      maxConcurrentMatches: 3,
      tables,
      pauseTables,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: turnScale,
      rematchRefuseRate: 0,
    },
    onPersonaAction: (sample) => samples.push(sample),
    personaSearch: search,
    personaPlayer,
    logger: {
      info: (event, fields) => {
        if (event === "persona_search_deadline") searchDeadlines += 1;
        if (event === "persona_search_time_limit") searchTimeLimits += 1;
        if (event === "persona_search_dropped") {
          const reason = String(fields?.reason);
          searchDrops[reason] = (searchDrops[reason] ?? 0) + 1;
        }
      },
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
      seat.sentAt = performance.now();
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

  const makeHumanSeat = (generation: number, index: number, onFinished: () => void): HumanSeat => {
    const id = `human-${generation}-${index}`;
    const seat: HumanSeat = {
      id,
      accountId: `bench-${id}`,
      latest: null,
      lastSentSeq: -1,
      sentCount: 0,
      timer: null,
      counter: 0,
      sentAt: null,
      send(message: ServerMessage): void {
        if (message.type === "state") {
          if (seat.sentAt !== null) {
            // Assentos de partidas contra persona têm geração negativa.
            const latencies = generation < 0 ? versusPersonaLatencies : humanLatencies;
            latencies.push(performance.now() - seat.sentAt);
            seat.sentAt = null;
          }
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
          onFinished();
          return;
        }
        scheduleHumanAction(seat);
      },
      close(): void {},
    };
    humanSeats.add(seat);
    return seat;
  };

  const join = (seat: HumanSeat, index: number): Promise<void> =>
    manager.handleMessage(seat, {
      type: "queue",
      v: V,
      action: "join",
      name: `Bench ${seat.id}`,
      deck: { kind: "starter", id: index === 0 ? "annie" : "garen" },
      mode: "casual",
    });

  const startHumanPair = async (): Promise<void> => {
    humanGeneration += 1;
    const generation = humanGeneration;
    const restart = (): void => {
      if (generation === humanGeneration) void startHumanPair();
    };
    const first = makeHumanSeat(generation, 1, restart);
    const second = makeHumanSeat(generation, 2, restart);
    await join(first, 0);
    await join(second, 1);
  };

  let solos = 0;
  /** Uma pessoa sozinha na fila: a persona entra como oponente. */
  const startSolo = async (): Promise<void> => {
    solos += 1;
    const seat = makeHumanSeat(-solos, 1, () => void startSolo());
    await join(seat, solos % 2);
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

  // Com a pausa, as mesas precisam abrir antes de a primeira pessoa chegar.
  const tablesDeadline = Date.now() + 20_000;
  while (Date.now() < tablesDeadline && tableRooms().length !== tables) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await startHumanPair();
  const soloRooms = () =>
    [...manager.runtime.roomsByCode.values()].filter(
      (room) =>
        room.status === "playing" &&
        room.seats.p1?.personaId === undefined &&
        room.seats.p2?.personaId !== undefined,
    );
  for (let i = 0; i < personaMatches; i += 1) {
    await startSolo();
    const soloDeadline = Date.now() + 20_000;
    while (Date.now() < soloDeadline && soloRooms().length <= i) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  const setupDeadline = Date.now() + 20_000;
  while (
    Date.now() < setupDeadline &&
    (tableRooms().length !== tables || humanRooms().length !== 1)
  ) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await manager.drain();
  }
  const initialTables = tableRooms().length;
  const initialHuman = humanRooms().length;
  if (initialTables !== tables || initialHuman < 1 || soloRooms().length !== personaMatches) {
    queue.close();
    throw new Error(`load setup failed: tables=${initialTables} humanMatches=${initialHuman}`);
  }

  if (settleMs > 0) {
    console.error("bench-ready");
    await new Promise((resolve) => setTimeout(resolve, settleMs));
  }
  const tableCodes = new Set(tableRooms().map((room) => room.record.code));
  const loopDelay = monitorEventLoopDelay({ resolution: 5 });
  samples.length = 0;
  search.maxSlices.length = 0;
  humanLatencies.length = 0;
  versusPersonaLatencies.length = 0;
  searchDeadlines = 0;
  searchTimeLimits = 0;
  for (const reason of Object.keys(searchDrops)) delete searchDrops[reason];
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
      tablePlayer,
      tableBudget: tableBudget ?? null,
      nodeEnv: process.env.NODE_ENV ?? "development",
      personaTables: tables,
      pauseTables,
      personaMatches,
      humanMatches: 1,
      planner: values.planner ?? null,
      plannerBudget: plannerConfig?.personaPlannerBudget ?? null,
      maxSearches: plannerConfig?.personaMaxSearches ?? null,
    },
    window: {
      wallMs: Math.round(wallMs),
      processCpuMs: Math.round(cpuMs),
      cpuPercentOfOneCore: Math.round((cpuMs / wallMs) * 10000) / 100,
      personaMoves,
      tableMoves: samples.filter((sample) => tableCodes.has(sample.roomCode)).length,
      personaMoveP95BlockMs: round(percentile(blocks, 0.95)),
      personaMoveMaxBlockMs: round(percentile(blocks, 1)),
      personaSearchP50Ms: round(percentile(thinks, 0.5)),
      personaSearchP95Ms: round(percentile(thinks, 0.95)),
      personaSearchP99Ms: round(percentile(thinks, 0.99)),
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
      humanActionAnswerP50Ms: round(percentile(humanLatencies, 0.5)),
      humanActionAnswerP99Ms: round(percentile(humanLatencies, 0.99)),
      versusPersonaActionsAnswered: versusPersonaLatencies.length,
      versusPersonaAnswerP50Ms: round(percentile(versusPersonaLatencies, 0.5)),
      versusPersonaAnswerP99Ms: round(percentile(versusPersonaLatencies, 0.99)),
      personaSearchesDone: search.maxSlices.length,
      personaSearchDrops: searchDrops,
      personaSearchDeadlines: searchDeadlines,
      personaSearchTimeLimits: searchTimeLimits,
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
  // With tables only, a match may end inside the window; with none there may be
  // no persona move at all.
  const expectsMoves = personaMatches > 0 || (tables > 0 && !pauseTables);
  if (minHuman < 1 || (expectsMoves && personaMoves === 0)) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
