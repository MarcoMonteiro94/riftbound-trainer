/**
 * How long an effect lasts. "This turn" ends in the Ending Phase; "until the
 * end of your next turn" survives one more turn; `whileSourceOnBoard` is the
 * span of a passive (365); `permanent` never ends by itself.
 */
export const DURATIONS = [
  "thisTurn",
  "untilEndOfNextTurn",
  "whileSourceOnBoard",
  "permanent",
] as const;

export type Duration = (typeof DURATIONS)[number];
