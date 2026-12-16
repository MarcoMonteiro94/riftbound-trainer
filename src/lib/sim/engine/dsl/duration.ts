/**
 * How long an effect lasts. "This turn" ends in the Ending Phase (317.2.c);
 * "this combat" at the end of the Combat (468.7.c); "until the end of next
 * turn" survives one more turn, of any player (the literal reading, #58);
 * "until your next turn" lasts through the controller's next turn; both end
 * at the same point as "this turn" (317.2.c). `whileSourceOnBoard` ends when
 * the object that created it leaves the board (a passive's span, 365);
 * `permanent` never ends by itself.
 */
export const DURATIONS = [
  "thisTurn",
  "thisCombat",
  "untilEndOfNextTurn",
  "untilYourNextTurn",
  "untilYourNextEndingPhase",
  "whileSourceOnBoard",
  "permanent",
] as const;

export type Duration = (typeof DURATIONS)[number];

/**
 * "For as long as this is attached": the source stays attached to the target
 * (or attached to anything, when the target is the source itself). Ends in
 * `detachCard` and in the Cleanup that removes off-board effects.
 */
export const ATTACHED_DURATION = "whileSourceAttached" as const;

/** Durations a `copyTraits` / `copyRulesText` step may ask for. */
export const COPY_DURATIONS = [...DURATIONS, ATTACHED_DURATION] as const;

export type CopyDuration = (typeof COPY_DURATIONS)[number];

/**
 * The durations a stored `ContinuousEffect` (#24) knows how to end: the ones
 * a step that creates an effect (`giveMight`, `grantKeyword`, `double`) may
 * ask for. Since #58, every duration.
 */
export const EFFECT_DURATIONS = DURATIONS;

export type EffectDuration = (typeof EFFECT_DURATIONS)[number];

/**
 * The windows of a Delayed Ability (391): a span of turns. `whileSourceOnBoard`
 * is not one (393: it works even after its source left the board), nor
 * `thisCombat` (no card creates one yet).
 */
export const DELAYED_DURATIONS = [
  "thisTurn",
  "untilEndOfNextTurn",
  "untilYourNextTurn",
  "untilYourNextEndingPhase",
  "permanent",
] as const satisfies readonly Duration[];

export type DelayedDuration = (typeof DELAYED_DURATIONS)[number];
