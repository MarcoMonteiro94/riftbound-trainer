/**
 * Partida completa Annie × Garen com as cartas reais (#106), com os bots do
 * repo escolhendo entre os `legalIntents`. A cada passo confere a conservação
 * de cartas, que um único assento age e (opcional) que todo intent legal dos
 * dois assentos é aceito por `applyIntent` no estado em que foi oferecido.
 */

import {
  applyIntent,
  assertConservation,
  createGame,
  hashState,
  legalIntents,
  SEATS,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { botInput, botRng, type Bot } from "@/lib/sim/ai";
import { starterMatchSetup } from "@/lib/sim/cards/decks/starter-defs";

export interface StarterMatchRun {
  readonly seed: number;
  readonly finished: boolean;
  readonly winner: Seat | null;
  readonly steps: number;
  readonly log: readonly IntentInput[];
  readonly state: GameState;
  readonly hash: string;
  /** Vezes que cada carta (por definição) foi posta na chain para ser jogada. */
  readonly played: ReadonlyMap<string, number>;
  /** Intents legais oferecidos e aceitos (0 quando `checkEveryIntent` é falso). */
  readonly intentsChecked: number;
}

export interface StarterMatchOptions {
  readonly maxSteps: number;
  readonly checkEveryIntent: boolean;
  /** Seed dos bots, à parte da seed da partida. */
  readonly botSeed?: number;
}

export function playStarterMatch(
  seed: number,
  bots: Readonly<Record<Seat, Bot>>,
  options: StarterMatchOptions,
): StarterMatchRun {
  const { config, defs, rules } = starterMatchSetup(seed);
  const botSeed = options.botSeed ?? 0xb07;
  let state = createGame(config, defs, rules);
  const log: IntentInput[] = [];
  const played = new Map<string, number>();
  let intentsChecked = 0;

  while (state.status.kind !== "finished" && log.length < options.maxSteps) {
    assertConservation(state);
    const legal = {
      p1: legalIntents(state, "p1", defs, rules),
      p2: legalIntents(state, "p2", defs, rules),
    };
    const acting = SEATS.filter((seat) => legal[seat].some((intent) => intent.type !== "concede"));
    // Simultaneous setup steps (#1030): both seats may act; p1 goes first deterministically.
    if (
      acting.length === 2 &&
      (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
    ) {
      acting.splice(1);
    }
    if (acting.length !== 1) {
      throw new Error(`seed ${seed}, step ${log.length}: ${acting.length} seats can act`);
    }
    const seat = acting[0]!;
    if (options.checkEveryIntent) {
      for (const owner of SEATS) {
        for (const intent of legal[owner]) {
          try {
            assertConservation(applyIntent(state, intent, defs, rules).state);
          } catch (error) {
            throw new Error(
              `seed ${seed}, step ${log.length}: legal intent rejected ${JSON.stringify(intent)}: ${String(error)}`,
              { cause: error },
            );
          }
          intentsChecked++;
        }
      }
    }
    const intent = bots[seat].choose(
      botInput(state, seat, defs, {
        rng: botRng(botSeed, seat, state.seq),
        rules,
        legal: legal[seat],
      }),
    );
    const result = applyIntent(state, intent, defs, rules);
    state = result.state;
    log.push(result.intent);
    for (const event of result.events) countPlayed(event, played);
  }
  assertConservation(state);
  const status = state.status;
  return {
    seed,
    finished: status.kind === "finished",
    winner: status.kind === "finished" ? status.winner : null,
    steps: log.length,
    log,
    state,
    hash: hashState(state),
    played,
    intentsChecked,
  };
}

function countPlayed(event: GameEvent, played: Map<string, number>): void {
  if (event.kind === "cardPlayed") played.set(event.defId, (played.get(event.defId) ?? 0) + 1);
}
