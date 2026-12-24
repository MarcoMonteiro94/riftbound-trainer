/**
 * Expected failures of the engine.
 *
 * An illegal intent is an ordinary outcome, not a bug: the UI shows the reason
 * and the state is left untouched. Each rejection carries a stable `code` so
 * tests and the UI can match on it without parsing messages. Later issues add
 * codes as they add intents.
 */

export const ILLEGAL_INTENT_CODES = [
  /** The intent does not match `intentSchema`. */
  "invalid_intent",
  /** `expectedSeq` is not the current `GameState.seq`. */
  "stale_seq",
  /** The match has finished; nothing more can happen. */
  "game_over",
  "game_not_started",
  "not_your_turn",
  "invalid_phase",
  /** The chain is not empty: the action needs a Neutral Open State (316.5.b). */
  "chain_not_empty",
  /** The seat does not hold Priority, which a Discretionary Action needs (312.1). */
  "no_priority",
  /** There is no chain to pass Priority on (339): end the turn with `endTurn` instead. */
  "chain_empty",
  "card_not_found",
  "invalid_target",
  /**
   * Not enough legal options for the targets of the spell or ability: it
   * cannot be put on the chain (355.8, 403.3).
   */
  "no_legal_targets",
  /** The card must be ready, but it is exhausted (415). */
  "card_exhausted",
  /** Only the controller of a card may activate its abilities (191.4). */
  "not_controller",
  /** The Rune Pool does not hold enough Energy or Power for the cost (131, 356.6). */
  "cannot_pay_cost",
  /** The card cannot be played now (152–155, 159.2, 310.1.a): wrong phase, turn or state. */
  "invalid_timing",
  /**
   * The chosen Location is not one the card may be played to (355.2, 359.2),
   * or not a Destination its Standard Move allows (144.4).
   */
  "invalid_location",
  /** A decision is pending: only `decide` and `concede` are accepted (333–335). */
  "decision_pending",
  /** `decide` from a seat other than the deciding one (412). */
  "not_your_decision",
  /** `decide` with no decision pending. */
  "no_pending_decision",
  /** The action needs a Neutral State, but a Showdown is ongoing (308, 316.9). */
  "showdown_in_progress",
  /** `passFocus` from a seat without Focus, or outside a Showdown (313, 347). */
  "no_focus",
  /** A card reference that is unknown or not visible to the seat (projection handles). */
  "invalid_reference",
  /** A rule or effect prohibits the action (restrictions, 363–366). */
  "restricted",
  /** The source has no activated ability with that id, or it does not work where the source is (380). */
  "unknown_ability",
  /** The ability's "use only while…" condition does not hold (377.2.b). */
  "condition_not_met",
  /** The ability was already used as many times as its limit allows this turn. */
  "ability_limit_reached",
] as const;

export type IllegalIntentCode = (typeof ILLEGAL_INTENT_CODES)[number];

export class IllegalIntentError extends Error {
  readonly code: IllegalIntentCode;
  /** The intent as submitted, for diagnostics and reproducible reports. */
  readonly intent: unknown;

  constructor(code: IllegalIntentCode, message: string, intent: unknown) {
    super(message);
    this.name = "IllegalIntentError";
    this.code = code;
    this.intent = intent;
  }
}

export function isIllegalIntentError(error: unknown): error is IllegalIntentError {
  return error instanceof IllegalIntentError;
}

/**
 * The state broke an engine invariant (a card in two zones, an orphan id).
 * Always an engine bug, never a rejected move.
 */
export class ConservationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConservationError";
  }
}

export const GAME_CONFIG_ERROR_CODES = [
  "unknown_definition",
  "wrong_card_type",
  "no_battlefield_left",
] as const;
export type GameConfigErrorCode = (typeof GAME_CONFIG_ERROR_CODES)[number];

/**
 * The match config names cards the definitions cannot back. The config's
 * shape is checked by `gameConfigSchema` (a `ZodError`); this covers what the
 * schema cannot see.
 */
export class GameConfigError extends Error {
  readonly code: GameConfigErrorCode;

  constructor(code: GameConfigErrorCode, message: string) {
    super(message);
    this.name = "GameConfigError";
    this.code = code;
  }
}

/**
 * The engine reached a state it should never reach (a Cleanup loop that does
 * not stabilize, a card with no definition). Always an engine bug; thrown
 * inside `produce`, so the input state is left untouched.
 */
export class InternalEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InternalEngineError";
  }
}

/** Throws the rejection for the intent being applied. */
export type Reject = (code: IllegalIntentCode, message: string) => never;

export function rejecter(rawIntent: unknown): Reject {
  return (code, message) => {
    throw new IllegalIntentError(code, message, rawIntent);
  };
}
