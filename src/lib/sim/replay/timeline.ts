/**
 * A linha do tempo de um replay (#1364): os passos (turno, quem jogou, tipo da
 * jogada, texto do log e placar), os marcos e o estado de qualquer passo, a
 * partir de estados guardados a cada `snapshotEvery` passos (o Immer
 * compartilha a estrutura, então guardar é barato). A carga roda de uma vez
 * (`loadReplayTimeline`) ou em partes, com progresso e cancelamento
 * (`loadReplayTimelineInParts`, #1384).
 *
 * O passo 0 é o estado inicial; o passo `n` é o estado depois de `n` jogadas.
 * Se os hashes gravados não batem (carta ou regra corrigida depois da
 * partida), o status é `outdated` e só os passos até o último checkpoint
 * conferido existem: nunca mostramos uma partida diferente da jogada.
 */

import { formatEvents, seenCards, type LogEntry, type SeenCards } from "@/lib/sim/client/log";
import { applyIntent } from "@/lib/sim/engine/apply-intent";
import { createGame } from "@/lib/sim/engine/create-game";
import { hashState } from "@/lib/sim/engine/hash";
import { projectState } from "@/lib/sim/engine/projection";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import type {
  CardDefinitionMap,
  CardInstanceId,
  GameEvent,
  GameState,
  Intent,
  Seat,
} from "@/lib/sim/engine";
import { replayDefinitions } from "./definitions";
import type { MatchReplay } from "./format";
import { tableKey } from "./table-changes";
import { resolveSeatNames } from "@/lib/sim/client/seat-names";

export const REPLAY_SNAPSHOT_EVERY = 5;

export interface ReplayStep {
  readonly index: number;
  /** Turno global (0 no setup). */
  readonly turn: number;
  /** Quem jogou; `null` no passo 0. */
  readonly seat: Seat | null;
  /** O nome gravado de quem jogou; `null` no passo 0. */
  readonly player: string | null;
  readonly type: Intent["type"] | "start";
  readonly lines: readonly ReplayLine[];
  readonly score: Readonly<Record<Seat, number>>;
  /** `false` quando a mesa fica igual à do passo anterior (#1384). */
  readonly changesTable: boolean;
}

export interface ReplayLine {
  readonly text: string;
  readonly minor: boolean;
  /** De quem é a linha; `null` quando não é de ninguém. */
  readonly seat: Seat | null;
  /** A carta que o texto nomeia primeiro; `null` quando não nomeia nenhuma. */
  readonly card: {
    readonly id: CardInstanceId;
    readonly defId: string | null;
    readonly name: string;
  } | null;
}

export type ReplayMark =
  | {
      readonly step: number;
      readonly kind: "turn" | "combat" | "end";
      readonly seat: Seat | null;
    }
  | ReplayPointMark;

/**
 * Uma mudança de placar: Conquer, Hold ou outra (Burn Out, efeito de carta).
 * A soma de `points` de um assento é o placar dele; uma conquista trocada por
 * compra (473.1.b) vale 0.
 */
export interface ReplayPointMark {
  readonly step: number;
  readonly kind: "conquer" | "hold" | "point";
  readonly seat: Seat;
  readonly points: number;
  /** O placar logo depois desta marca. */
  readonly score: Readonly<Record<Seat, number>>;
}

export interface ReplayTimeline {
  readonly status: "ok" | "outdated";
  /** Último passo disponível; `null` quando nem o estado inicial confere. */
  readonly lastReliableStep: number | null;
  readonly steps: readonly ReplayStep[];
  readonly marks: readonly ReplayMark[];
  /** O estado completo do passo; lança `RangeError` fora de `steps`. */
  stateAt(step: number): GameState;
}

export interface ReplayTimelineOptions {
  /** O assento de quem assiste: o log diz "You" e "Opponent" a partir dele. */
  readonly viewer: Seat;
  readonly defs?: CardDefinitionMap;
  /** Quem assiste não jogou (admin): o log usa o nome dos dois, sem "You". */
  readonly spectator?: boolean;
  readonly snapshotEvery?: number;
}

function marksOf(
  step: number,
  events: readonly GameEvent[],
  scoreBefore: Readonly<Record<Seat, number>>,
): ReplayMark[] {
  const score = { ...scoreBefore };
  const marks: ReplayMark[] = [];
  // A marca de Conquer/Hold que ainda espera o `pointsGained` dela.
  let scoring: number | null = null;
  const point = (kind: ReplayPointMark["kind"], seat: Seat) =>
    marks.push({ step, kind, seat, points: 0, score: { ...score } }) - 1;
  for (const event of events) {
    if (event.kind === "turnStarted") marks.push({ step, kind: "turn", seat: event.turnPlayer });
    else if (event.kind === "combatStarted") marks.push({ step, kind: "combat", seat: null });
    else if (event.kind === "gameEnded") marks.push({ step, kind: "end", seat: null });
    else if (event.kind === "scored") scoring = point(event.method, event.seat);
    else if (event.kind === "pointsGained" || event.kind === "pointsLost") {
      const delta = event.kind === "pointsGained" ? event.amount : -event.amount;
      score[event.seat] += delta;
      const waiting = scoring === null ? undefined : (marks[scoring] as ReplayPointMark);
      const index =
        waiting?.seat === event.seat && delta > 0 ? scoring! : point("point", event.seat);
      const mark = marks[index] as ReplayPointMark;
      marks[index] = { ...mark, points: mark.points + delta, score: { ...score } };
      scoring = null;
    }
  }
  return marks;
}

/** A carta nomeada primeiro no texto da linha. */
function mainCard(entry: LogEntry, state: GameState, seen: SeenCards): ReplayLine["card"] {
  let first = -1;
  let at = Infinity;
  entry.cardNames.forEach((name, index) => {
    const position = entry.text.indexOf(name);
    if (position >= 0 && position < at) [first, at] = [index, position];
  });
  if (first < 0) return null;
  const id = entry.cardRefs[first]!;
  return {
    id,
    defId: state.cards[id]?.defId ?? seen[id] ?? null,
    name: entry.cardNames[first]!,
  };
}

/**
 * Monta a linha do tempo um passo por vez; cada `yield` diz quantas jogadas já
 * foram refeitas e é onde a carga em partes pode parar.
 */
function* buildTimeline(
  replay: MatchReplay,
  { viewer, defs: given, spectator, snapshotEvery = REPLAY_SNAPSHOT_EVERY }: ReplayTimelineOptions,
): Generator<number, ReplayTimeline, void> {
  const defs = given ?? replayDefinitions(replay.config);
  const intents = replay.intents;
  const expected = new Map(replay.checkpoints.map(({ step, hash }) => [step, hash]));

  const steps: ReplayStep[] = [];
  const marks: ReplayMark[] = [];
  const snapshots: GameState[] = [];
  let lastReliableStep: number | null = null;
  let matches = true;
  let table = "";
  const opponent: Seat = viewer === "p1" ? "p2" : "p1";
  const playerNames = spectator
    ? resolveSeatNames(replay.players)
    : { [opponent]: replay.players[opponent] };

  const push = (
    state: GameState,
    before: GameState,
    events: readonly GameEvent[],
    seat: Seat | null,
    type: ReplayStep["type"],
  ) => {
    const index = steps.length;
    const seen = seenCards(before, state, events, viewer);
    const view = projectState(state, viewer);
    const lines = formatEvents(events, { view, defs, viewer, seen, playerNames });
    const previous = table;
    table = tableKey(state, defs);
    steps.push({
      index,
      turn: state.turn.number,
      seat,
      player: seat === null ? null : replay.players[seat],
      type,
      lines: lines.map((entry) => ({
        text: entry.text,
        minor: entry.minor,
        seat: entry.seat,
        card: mainCard(entry, state, seen),
      })),
      score: { p1: state.players.p1.points, p2: state.players.p2.points },
      changesTable: table !== previous,
    });
    marks.push(
      ...marksOf(index, events, {
        p1: before.players.p1.points,
        p2: before.players.p2.points,
      }),
    );
    if (index % snapshotEvery === 0) snapshots.push(state);
    const hash = expected.get(index);
    if (hash !== undefined) {
      if (hashState(state) === hash) lastReliableStep = index;
      else matches = false;
    }
  };

  // As definições já custaram uma fatia.
  yield 0;
  try {
    let state = createGame(replay.config, defs, DEFAULT_RULES);
    push(state, state, [], null, "start");
    for (const input of intents) {
      if (!matches) break;
      yield steps.length - 1;
      const result = applyIntent(state, input, defs, DEFAULT_RULES);
      push(result.state, state, result.events, result.intent.seat, result.intent.type);
      state = result.state;
    }
    if (matches && hashState(state) === replay.finalHash) lastReliableStep = steps.length - 1;
    else matches = false;
  } catch {
    // Jogada que as regras de hoje recusam, ou carta que saiu do catálogo.
    matches = false;
  }

  const available = lastReliableStep === null ? 0 : lastReliableStep + 1;
  steps.length = available;

  return {
    status: matches ? "ok" : "outdated",
    lastReliableStep,
    steps,
    marks: marks.filter((mark) => mark.step < available),
    stateAt(step) {
      if (!Number.isInteger(step) || step < 0 || step >= available) {
        throw new RangeError(`Replay step ${step} is out of range`);
      }
      const base = Math.floor(step / snapshotEvery);
      let state = snapshots[base]!;
      for (let index = base * snapshotEvery; index < step; index += 1) {
        // Trusted: a carga já validou esta jogada; aqui só importa a velocidade.
        state = applyIntent(state, intents[index]!, defs, DEFAULT_RULES, { trusted: true }).state;
      }
      return state;
    },
  };
}

export function loadReplayTimeline(
  replay: MatchReplay,
  options: ReplayTimelineOptions,
): ReplayTimeline {
  const work = buildTimeline(replay, options);
  let next = work.next();
  while (!next.done) next = work.next();
  return next.value;
}

export interface ReplayLoadOptions extends ReplayTimelineOptions {
  /** Cancela a carga: a promessa rejeita com `signal.reason` e nada mais roda. */
  readonly signal?: AbortSignal;
  /** Jogadas refeitas de um total, a cada vez que o controle volta. */
  readonly onProgress?: (done: number, total: number) => void;
  /** Quanto uma fatia trabalha antes de devolver o controle à tela. */
  readonly sliceMs?: number;
  readonly now?: () => number;
  readonly pause?: () => Promise<void>;
}

export const REPLAY_SLICE_MS = 8;

/** A mesma linha do tempo de `loadReplayTimeline`, sem travar a tela. */
export async function loadReplayTimelineInParts(
  replay: MatchReplay,
  {
    signal,
    onProgress,
    sliceMs = REPLAY_SLICE_MS,
    now = () => performance.now(),
    pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    ...options
  }: ReplayLoadOptions,
): Promise<ReplayTimeline> {
  signal?.throwIfAborted();
  const work = buildTimeline(replay, options);
  const total = replay.intents.length;
  let sliceStart = now();
  let next = work.next();
  while (!next.done) {
    if (now() - sliceStart >= sliceMs) {
      onProgress?.(next.value, total);
      await pause();
      signal?.throwIfAborted();
      sliceStart = now();
    }
    next = work.next();
  }
  onProgress?.(total, total);
  return next.value;
}
