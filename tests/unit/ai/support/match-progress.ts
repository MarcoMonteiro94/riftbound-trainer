/**
 * #1372, propriedade da #1373: numa partida gerada do catálogo com o
 * `randomBot` (sorteio uniforme entre os intents legais, `botRng(botSeed = seed)`),
 * todo estado em andamento tem ao menos uma jogada legal para alguém além de
 * Concede. Roda em sequência (o total é `PROGRESS_MATCHES`, 60 no CI; 300 à
 * mão).
 *
 * As 60 seeds do CI foram escolhidas entre as 300: todas as que passam por um
 * `chooseName` e as partidas mais curtas, para cobrir a decisão sem estourar
 * o tempo do shard.
 */

import { botRng } from "@/lib/sim/ai";
import { deckableLegendNames, randomMatch } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  legalIntents,
  nextInt,
  type DecisionValue,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

const TRUSTED = { trusted: true } as const;

/**
 * Steps checked per match in the property run. The five dead seeds below run
 * to the end; here 17 steps per match cover the opening and the early
 * chooseName decisions within the shard budget.
 */
export const PROGRESS_STEPS = 17;

/** Default of the CI: 60 curated seeds; `PROGRESS_MATCHES=300` for the full run. */
export const PROGRESS_MATCHES_DEFAULT = 60;

/** Among seeds 1..300: every seed with a chooseName (11) plus the shortest matches. */
export const CURATED_PROGRESS_SEEDS: readonly number[] = [
  10, 15, 18, 19, 21, 22, 24, 44, 49, 53, 57, 60, 75, 82, 83, 89, 101, 102, 103, 107, 108, 113, 116,
  117, 123, 124, 126, 131, 136, 137, 141, 156, 169, 185, 189, 190, 201, 207, 208, 210, 214, 216,
  217, 224, 231, 239, 241, 248, 254, 255, 256, 261, 263, 271, 279, 280, 282, 286, 289, 298,
];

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
  readonly chooseNameMatches: number;
  readonly failures: readonly ProgressFailure[];
}

/** Match count: `PROGRESS_MATCHES` env (e.g. 300) or 60 in CI. */
export function progressMatchCount(raw: string | undefined = process.env.PROGRESS_MATCHES): number {
  if (raw === undefined || raw === "") return PROGRESS_MATCHES_DEFAULT;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`PROGRESS_MATCHES must be a positive whole number, got "${raw}"`);
  }
  return parsed;
}

/** The curated seeds, extended with low seeds when a larger manual total is asked. */
export function progressSeeds(total: number): readonly number[] {
  if (total <= CURATED_PROGRESS_SEEDS.length) return CURATED_PROGRESS_SEEDS.slice(0, total);
  const seeds = [...CURATED_PROGRESS_SEEDS];
  const seen = new Set(seeds);
  for (let seed = 1; seeds.length < total; seed++) {
    if (seen.has(seed)) continue;
    seeds.push(seed);
    seen.add(seed);
  }
  return seeds;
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

/** Checks every seed in `seeds`; records every dead end with its decision. */
export function checkMatchProgress(
  seeds: readonly number[] = progressSeeds(PROGRESS_MATCHES_DEFAULT),
  maxSteps: number = PROGRESS_STEPS,
): ProgressSummary {
  const legends = deckableLegendNames();
  const failures: ProgressFailure[] = [];
  let steps = 0;
  let finished = 0;
  let chooseNameMatches = 0;
  for (const seed of seeds) {
    const pair = progressLegends(seed, legends);
    const { config, defs } = randomMatch(pair, seed);
    let state = createGame(config, defs);
    let step = 0;
    let sawChooseName = false;
    while (state.status.kind !== "finished" && step < maxSteps) {
      if (state.pendingDecision?.kind === "chooseName") sawChooseName = true;
      const legal = {
        p1: legalIntents(state, "p1", defs, undefined, TRUSTED),
        p2: legalIntents(state, "p2", defs, undefined, TRUSTED),
      };
      const acting = (["p1", "p2"] as const).filter((seat) =>
        legal[seat].some((intent) => intent.type !== "concede"),
      );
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
      const choices = legal[seat].filter((intent) => intent.type !== "concede");
      const pool = choices.length > 0 ? choices : legal[seat];
      const intent: IntentInput = pool[nextInt(botRng(seed, seat, state.seq), pool.length).value]!;
      state = applyIntent(state, intent, defs, undefined, TRUSTED).state;
      step += 1;
      steps += 1;
    }
    if (sawChooseName) chooseNameMatches += 1;
    if (state.status.kind === "finished") finished += 1;
  }
  return { checked: seeds.length, steps, finished, chooseNameMatches, failures };
}
