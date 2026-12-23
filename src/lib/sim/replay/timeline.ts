/**
 * A linha do tempo de um replay (#1364): os passos (turno, quem jogou, tipo da
 * jogada, texto do log e placar), os marcos e o estado de qualquer passo, a
 * partir de estados guardados a cada `snapshotEvery` passos (o Immer
 * compartilha a estrutura, então guardar é barato).
 *
 * O passo 0 é o estado inicial; o passo `n` é o estado depois de `n` jogadas.
 * Se os hashes gravados não batem (carta ou regra corrigida depois da
 * partida), o status é `outdated` e só os passos até o último checkpoint
 * conferido existem: nunca mostramos uma partida diferente da jogada.
 */

import { formatEvents, seenCards } from "@/lib/sim/client/log";
import { applyIntent } from "@/lib/sim/engine/apply-intent";
import { createGame } from "@/lib/sim/engine/create-game";
import { hashState } from "@/lib/sim/engine/hash";
import { projectState } from "@/lib/sim/engine/projection";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import type { CardDefinitionMap, GameEvent, GameState, Intent, Seat } from "@/lib/sim/engine";
import { replayDefinitions } from "./definitions";
import type { MatchReplay } from "./format";
import { resolveSeatNames } from "@/lib/sim/client/seat-names";

export const REPLAY_SNAPSHOT_EVERY = 10;

export interface ReplayStep {
  readonly index: number;
  /** Turno global (0 no setup). */
  readonly turn: number;
  /** Quem jogou; `null` no passo 0. */
  readonly seat: Seat | null;
  /** O nome gravado de quem jogou; `null` no passo 0. */
  readonly player: string | null;
  readonly type: Intent["type"] | "start";
  readonly lines: readonly { readonly text: string; readonly minor: boolean }[];
  readonly score: Readonly<Record<Seat, number>>;
}

export interface ReplayMark {
  readonly step: number;
  readonly kind: "turn" | "conquer" | "combat" | "end";
  readonly seat: Seat | null;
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

function marksOf(step: number, events: readonly GameEvent[]): ReplayMark[] {
  return events.flatMap((event): ReplayMark[] => {
    if (event.kind === "turnStarted") return [{ step, kind: "turn", seat: event.turnPlayer }];
    if (event.kind === "scored" && event.method === "conquer") {
      return [{ step, kind: "conquer", seat: event.seat }];
    }
    if (event.kind === "combatStarted") return [{ step, kind: "combat", seat: null }];
    if (event.kind === "gameEnded") return [{ step, kind: "end", seat: null }];
    return [];
  });
}

export function loadReplayTimeline(
  replay: MatchReplay,
  { viewer, defs: given, spectator, snapshotEvery = REPLAY_SNAPSHOT_EVERY }: ReplayTimelineOptions,
): ReplayTimeline {
  const defs = given ?? replayDefinitions(replay.config);
  const intents = replay.intents;
  const expected = new Map(replay.checkpoints.map(({ step, hash }) => [step, hash]));

  const steps: ReplayStep[] = [];
  const marks: ReplayMark[] = [];
  const snapshots: GameState[] = [];
  let lastReliableStep: number | null = null;
  let matches = true;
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
    const lines = formatEvents(events, {
      view: projectState(state, viewer),
      defs,
      viewer,
      seen: seenCards(before, state, events, viewer),
      playerNames,
    });
    steps.push({
      index,
      turn: state.turn.number,
      seat,
      player: seat === null ? null : replay.players[seat],
      type,
      lines: lines.map(({ text, minor }) => ({ text, minor })),
      score: { p1: state.players.p1.points, p2: state.players.p2.points },
    });
    marks.push(...marksOf(index, events));
    if (index % snapshotEvery === 0) snapshots.push(state);
    const hash = expected.get(index);
    if (hash !== undefined) {
      if (hashState(state) === hash) lastReliableStep = index;
      else matches = false;
    }
  };

  try {
    let state = createGame(replay.config, defs, DEFAULT_RULES);
    push(state, state, [], null, "start");
    for (const input of intents) {
      if (!matches) break;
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
