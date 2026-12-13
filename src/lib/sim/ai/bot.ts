/**
 * The bot contract. A bot plays with the information a human has: the seat's
 * projection of the state (`projectState`) and the intents the host says are
 * legal for it (the same list the UI shows a player, so not hidden
 * information), never the full state.
 *
 * `defs` holds only the definitions of cards the seat can see in its view: the
 * full map would tell the bot which cards the opponent's deck may hold.
 *
 * A bot is a pure function of its input. Randomness comes from `rng`, which
 * the host derives from a bot seed, the seat and `GameState.seq` (`botRng`).
 * The bot seed is not the match seed: from it a bot could rebuild the deck
 * shuffles. A match between bots is reproducible from its config and bot seed,
 * and its log replays without either bot.
 */

import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  legalIntents,
  nextUint32,
  projectState,
  seedRng,
  type CardDefinition,
  type CardDefinitionMap,
  type EngineRules,
  type GameState,
  type IntentInput,
  type RngState,
  type Seat,
} from "@/lib/sim/engine";

export interface BotInput {
  /** `projectState(state, seat)`: hidden cards are placeholders, `rng` is scrubbed. */
  readonly view: GameState;
  readonly seat: Seat;
  /**
   * `legalIntents(state, seat)` computed by the host on the full state; never
   * empty mid-match. A decision over the seat's own hidden cards (a `look` or
   * `predict` of its Main Deck) names their real ids, which `view` and `defs`
   * do not show yet (the projection's Phase 3 gap).
   */
  readonly legal: readonly IntentInput[];
  /** Definitions of the cards visible in `view`, keyed by `defId`. */
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  /** The bot's own seeded generator for this decision (`botRng`). */
  readonly rng: RngState;
}

export interface Bot {
  readonly name: string;
  /** The intent to submit for `input.seat`. It must be legal on the host's state. */
  choose(input: BotInput): IntentInput;
}

const SEAT_SALT: Record<Seat, number> = { p1: 0x27d4eb2f, p2: 0x165667b1 };

/**
 * The generator a bot gets for one decision: derived from the bot seed (never
 * the match seed), the seat and the state's `seq`, so it is reproducible and
 * differs on every step.
 */
export function botRng(botSeed: number, seat: Seat, seq: number): RngState {
  const mixed =
    Math.imul(botSeed | 0, 0x9e3779b1) ^ Math.imul(seq + 1, 0x85ebca6b) ^ SEAT_SALT[seat];
  return seedRng(nextUint32(seedRng(mixed)).value);
}

export interface BotInputOptions {
  readonly rng: RngState;
  readonly rules?: EngineRules;
  /** Defaults to `legalIntents(state, seat, defs, rules)`. */
  readonly legal?: readonly IntentInput[];
}

/** The definitions of the cards a `view` shows (hidden placeholders have none). */
export function visibleDefs(view: GameState, defs: CardDefinitionMap): CardDefinitionMap {
  const visible: Record<string, CardDefinition> = {};
  for (const card of Object.values(view.cards)) {
    const def = defs[card.defId];
    if (card.defId !== HIDDEN_DEF_ID && def) visible[card.defId] = def;
  }
  return visible;
}

/** What the host hands a bot for `seat` on the full `state`. */
export function botInput(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  options: BotInputOptions,
): BotInput {
  const rules = options.rules ?? DEFAULT_RULES;
  const view = projectState(state, seat);
  return {
    view,
    seat,
    legal: options.legal ?? legalIntents(state, seat, defs, rules),
    defs: visibleDefs(view, defs),
    rules,
    rng: options.rng,
  };
}
