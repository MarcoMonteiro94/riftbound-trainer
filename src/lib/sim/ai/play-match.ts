/**
 * Bot against bot: runs a match from its config until it ends or `maxSteps`
 * intents were applied. The host keeps the full state; each bot only gets its
 * `BotInput`. The log is the applied intents in order, so
 * `replay(config, log, defs)` rebuilds the final state.
 */

import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  isIllegalIntentError,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type EngineRules,
  type GameConfigInput,
  type GameEndReason,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { botInput, botRng, type Bot } from "./bot";

/** Bot intents are engine-built canonical moves: the sanctioned fast path (#126). */
const TRUSTED = { trusted: true } as const;

export interface PlayMatchOptions {
  readonly maxSteps: number;
  readonly rules?: EngineRules;
  /**
   * Seed of the bots' generators (`botRng`). Kept apart from the match seed on
   * purpose: a bot that could recover the match seed from its rng could rebuild
   * the deck shuffles. The host picks it (at random, outside the pure layers);
   * defaults to 0, which is enough for bot-against-bot tests.
   */
  readonly botSeed?: number;
}

export interface MatchResult {
  /** True when the match ended (victory or concession) within `maxSteps`. */
  readonly finished: boolean;
  readonly winner: Seat | null;
  readonly reason: GameEndReason | null;
  /** Intents applied (the log's length). */
  readonly steps: number;
  readonly log: readonly IntentInput[];
  readonly state: GameState;
}

/**
 * The seat expected to act now: the one with a legal intent besides
 * `concede`. The engine gives one such seat in a running match, or both in the
 * simultaneous setup steps (battlefield pick, #1030 mulligan), where p1 goes
 * first deterministically.
 */
function actingSeat(state: GameState, legal: Record<Seat, IntentInput[]>): Seat {
  const acting = SEATS.filter((seat) => legal[seat].some((intent) => intent.type !== "concede"));
  if (
    acting.length === 2 &&
    (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
  ) {
    return acting[0]!;
  }
  if (acting.length !== 1) {
    throw new Error(`playMatch: expected one seat to act, got [${acting.join(", ")}]`);
  }
  return acting[0]!;
}

export function playMatch(
  config: GameConfigInput,
  defs: CardDefinitionMap,
  bots: Readonly<Record<Seat, Bot>>,
  options: PlayMatchOptions,
): MatchResult {
  const rules = options.rules ?? DEFAULT_RULES;
  let state = createGame(config, defs, rules);
  const botSeed = options.botSeed ?? 0;
  const log: IntentInput[] = [];

  while (state.status.kind !== "finished" && log.length < options.maxSteps) {
    const legal = {
      p1: legalIntents(state, "p1", defs, rules, TRUSTED),
      p2: legalIntents(state, "p2", defs, rules, TRUSTED),
    };
    const seat = actingSeat(state, legal);
    const bot = bots[seat];
    const intent = bot.choose(
      botInput(state, seat, defs, {
        rng: botRng(botSeed, seat, state.seq),
        rules,
        legal: legal[seat],
      }),
    );
    if (intent.seat !== seat) {
      throw new Error(`playMatch: bot ${bot.name} (${seat}) answered for ${intent.seat}`);
    }
    try {
      state = applyIntent(state, intent, defs, rules, TRUSTED).state;
    } catch (error) {
      if (isIllegalIntentError(error)) {
        throw new Error(
          `playMatch: bot ${bot.name} (${seat}) chose an illegal intent: ${error.message}`,
        );
      }
      throw error;
    }
    log.push(intent);
  }

  const status = state.status;
  return {
    finished: status.kind === "finished",
    winner: status.kind === "finished" ? status.winner : null,
    reason: status.kind === "finished" ? status.reason : null,
    steps: log.length,
    log,
    state,
  };
}
