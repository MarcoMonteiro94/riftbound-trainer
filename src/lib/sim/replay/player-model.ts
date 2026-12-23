/**
 * O modelo da tela do replay (#1424), puro: junta os passos da linha do tempo em
 * jogadas (um passo que não muda a mesa fica com a jogada anterior), os turnos
 * da barra, os momentos (turno, Conquer, Hold, combate e fim) e as contas de
 * navegação. A tela não lê `ReplayTimeline` direto.
 */

import type { Seat } from "@/lib/sim/engine";
import type { ReplayLine, ReplayTimeline } from "./timeline";

export const REPLAY_SPEEDS = [0.5, 1, 2, 3] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
/** Quanto cada jogada fica na tela a 1x. */
export const REPLAY_PLAY_MS = 1500;

export interface ReplayPlay {
  /** O passo cujo estado a mesa mostra (`stateAt`). */
  readonly step: number;
  /** Turno global (0 no setup). */
  readonly turn: number;
  readonly score: Readonly<Record<Seat, number>>;
  /** `true` quando o placar mudou nesta jogada. */
  readonly scored: boolean;
  /** As linhas principais do passo e dos passos seguintes que não mudam a mesa. */
  readonly lines: readonly ReplayLine[];
}

export interface ReplayTurnSegment {
  readonly turn: number;
  /** Dono do turno; `null` no setup. */
  readonly seat: Seat | null;
  /** Número do turno do jogador; 0 no setup. */
  readonly number: number;
  /** Primeira e última jogada do turno (índices de `plays`). */
  readonly from: number;
  readonly to: number;
}

export type ReplayMomentKind = "turn" | "conquer" | "hold" | "combat" | "end";

export interface ReplayMoment {
  readonly play: number;
  readonly kind: ReplayMomentKind;
  readonly seat: Seat | null;
}

export interface ReplayModel {
  readonly plays: readonly ReplayPlay[];
  readonly turns: readonly ReplayTurnSegment[];
  readonly moments: readonly ReplayMoment[];
  /** Passos da partida inteira, para a escala da barra (com o trecho perdido). */
  readonly totalSteps: number;
}

const TURN_LINE = /^Turn \d+ · /;

export function buildReplayModel(
  timeline: Pick<ReplayTimeline, "steps" | "marks">,
  totalSteps: number,
): ReplayModel {
  const plays: {
    step: number;
    turn: number;
    score: Readonly<Record<Seat, number>>;
    scored: boolean;
    lines: ReplayLine[];
  }[] = [];
  /** Passo → jogada que o mostra. */
  const playOfStep: number[] = [];
  // Como o log da partida por padrão: os detalhes (fases, Cleanup) ficam de fora.
  // O início de turno também: o registro já abre cada turno com o título dele.
  const key = (lines: readonly ReplayLine[]) =>
    lines.filter((line) => !line.minor && !TURN_LINE.test(line.text));
  for (const step of timeline.steps) {
    const previous = plays.at(-1);
    if (previous !== undefined && !step.changesTable) {
      previous.lines.push(...key(step.lines));
    } else {
      plays.push({
        step: step.index,
        turn: step.turn,
        score: step.score,
        scored:
          previous !== undefined &&
          (step.score.p1 !== previous.score.p1 || step.score.p2 !== previous.score.p2),
        lines: key(step.lines),
      });
    }
    playOfStep[step.index] = plays.length - 1;
  }

  const owners = new Map<number, Seat>();
  const numbers = new Map<number, number>();
  const taken: Record<Seat, number> = { p1: 0, p2: 0 };
  const moments: ReplayMoment[] = [];
  for (const mark of timeline.marks) {
    const play = playOfStep[mark.step];
    if (play === undefined || mark.kind === "point") continue;
    if (mark.kind === "turn") {
      const turn = timeline.steps[mark.step]!.turn;
      owners.set(turn, mark.seat!);
      numbers.set(turn, (taken[mark.seat!] += 1));
    }
    moments.push({ play, kind: mark.kind, seat: mark.seat });
  }

  const turns: ReplayTurnSegment[] = [];
  plays.forEach((play, index) => {
    const last = turns.at(-1);
    if (last?.turn === play.turn) {
      turns[turns.length - 1] = { ...last, to: index };
      return;
    }
    turns.push({
      turn: play.turn,
      seat: owners.get(play.turn) ?? null,
      number: numbers.get(play.turn) ?? 0,
      from: index,
      to: index,
    });
  });

  return { plays, turns, moments, totalSteps: Math.max(totalSteps, timeline.steps.length) };
}

/** A última jogada que começa em `step` ou antes. */
export function playAtStep(model: ReplayModel, step: number): number {
  let low = 0;
  let high = model.plays.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (model.plays[middle]!.step <= step) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Onde um passo cai na barra, de 0 a 100. */
export function stepPercent(model: ReplayModel, step: number): number {
  return model.totalSteps <= 1 ? 0 : (step / (model.totalSteps - 1)) * 100;
}

/** O próximo (ou anterior) momento; sem nenhum, a ponta. */
export function momentFrom(model: ReplayModel, play: number, direction: 1 | -1): number {
  if (direction === 1) {
    return model.moments.find((moment) => moment.play > play)?.play ?? model.plays.length - 1;
  }
  return model.moments.findLast((moment) => moment.play < play)?.play ?? 0;
}

export function turnOfPlay(model: ReplayModel, play: number): ReplayTurnSegment {
  return model.turns.find((turn) => play <= turn.to) ?? model.turns.at(-1)!;
}

const DEED = /\b(played|scored|conceded|moved|used|hid|won)\b/;

/** A linha que resume a jogada: o que alguém fez; sem isso, a primeira. */
export function headline(play: ReplayPlay): ReplayLine | null {
  return play.lines.find((line) => DEED.test(line.text)) ?? play.lines[0] ?? null;
}
