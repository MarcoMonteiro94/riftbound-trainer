/**
 * #1372, propriedade da #1373: numa partida gerada do catálogo com `randomBot`
 * nos dois assentos, todo estado em andamento tem ao menos uma jogada legal
 * para alguém além de Concede. A partida roda com o mesmo caminho do
 * `playMatch` (candidatos `trusted`, bot com `botRng(botSeed = seed)`).
 *
 * Separado do teste para um processo filho rodar uma fatia das 300 partidas.
 */

import { botInput, botRng, randomBot } from "@/lib/sim/ai";
import { deckableLegendNames, randomMatch } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  legalIntents,
  SEATS,
  type DecisionValue,
  type Seat,
} from "@/lib/sim/engine";

const TRUSTED = { trusted: true } as const;

export const PROGRESS_MATCHES = 300;
export const PROGRESS_MAX_STEPS = 3_000;

export interface ProgressFailure {
  readonly seed: number;
  readonly legends: readonly [string, string];
  readonly step: number;
  readonly turn: number;
  readonly phase: string;
  readonly pendingDecision: {
    readonly kind: string;
    readonly seat: Seat;
    readonly params: Readonly<Record<string, DecisionValue>>;
    readonly optionCount: number;
  } | null;
}

export interface ProgressSummary {
  readonly checked: number;
  readonly steps: number;
  readonly finished: number;
  readonly failures: readonly ProgressFailure[];
}

/** The pair of Legends for `seed`: deterministic, different seats and spread over the pool. */
export function progressLegends(
  seed: number,
  legends: readonly string[] = deckableLegendNames(),
): [string, string] {
  const first = (seed - 1) % legends.length;
  let second = (seed * 7 + 3) % legends.length;
  if (second === first) second = (second + 1) % legends.length;
  return [legends[first]!, legends[second]!];
}

/** Checks `count` matches from `start` seed; records every dead end with its decision. */
export function checkMatchProgress(
  start: number,
  count: number,
  maxSteps: number = PROGRESS_MAX_STEPS,
): ProgressSummary {
  const legends = deckableLegendNames();
  const failures: ProgressFailure[] = [];
  let steps = 0;
  let finished = 0;
  for (let seed = start; seed < start + count; seed++) {
    const pair = progressLegends(seed, legends);
    const { config, defs } = randomMatch(pair, seed);
    let state = createGame(config, defs);
    let step = 0;
    while (state.status.kind !== "finished" && step < maxSteps) {
      const legal = {
        p1: legalIntents(state, "p1", defs, undefined, TRUSTED),
        p2: legalIntents(state, "p2", defs, undefined, TRUSTED),
      };
      const acting = SEATS.filter((seat) => legal[seat].some((i) => i.type !== "concede"));
      if (acting.length === 0) {
        const decision = state.pendingDecision;
        failures.push({
          seed,
          legends: pair,
          step,
          turn: state.turn.number,
          phase: state.turn.phase,
          pendingDecision:
            decision === null
              ? null
              : {
                  kind: decision.kind,
                  seat: decision.seat,
                  params: decision.params,
                  optionCount: decision.options.length,
                },
        });
        break;
      }
      const seat = acting[0]!;
      const input = botInput(state, seat, defs, {
        rng: botRng(seed, seat, state.seq),
        legal: legal[seat],
      });
      const intent = randomBot.choose(input);
      state = applyIntent(state, intent, defs, undefined, TRUSTED).state;
      step += 1;
      steps += 1;
    }
    if (state.status.kind === "finished") finished += 1;
  }
  return { checked: count, steps, finished, failures };
}
