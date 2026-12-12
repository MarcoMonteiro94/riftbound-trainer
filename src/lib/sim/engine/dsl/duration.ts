/**
 * How long an effect lasts. "This turn" ends in the Ending Phase (317.2.c);
 * "this combat" at the end of the Combat (468.7.c); "until the end of your
 * next turn" survives one more turn; `whileSourceOnBoard` is the span of a
 * passive (365); `permanent` never ends by itself.
 */
export const DURATIONS = [
  "thisTurn",
  "thisCombat",
  "untilEndOfNextTurn",
  "whileSourceOnBoard",
  "permanent",
] as const;

export type Duration = (typeof DURATIONS)[number];

/**
 * The durations a stored `ContinuousEffect` (#24) knows how to end: the ones
 * a step that creates an effect (`giveMight`, `grantKeyword`, `double`) may
 * ask for. The others need the delayed-expiration issue (until the end of the
 * next turn) or a passive provider (while the source is on the board).
 */
export const EFFECT_DURATIONS = [
  "thisTurn",
  "thisCombat",
  "permanent",
] as const satisfies readonly Duration[];

export type EffectDuration = (typeof EFFECT_DURATIONS)[number];
