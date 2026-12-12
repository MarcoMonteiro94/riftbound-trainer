/**
 * Intents: the only way a match state changes.
 *
 * Every intent names the acting `seat` and may carry `expectedSeq`, the
 * `GameState.seq` the sender believes the match is at; a mismatch is rejected
 * as `stale_seq`. The schema is the validation boundary for intents coming
 * from the UI, the network or a JSON log. Later issues add intents to the union.
 */

import { z } from "zod";
import { MAX_MULLIGAN } from "./config";
import { SEATS, cardInstanceId } from "./types";

export const seatSchema = z.enum(SEATS);

const base = {
  seat: seatSchema,
  expectedSeq: z.number().int().min(0).optional(),
};

/** A player may concede at any time (650); in 1v1 the other player wins (651.1). */
export const concedeIntent = z.object({ ...base, type: z.literal("concede") });

/**
 * Activate one of a basic rune's Add abilities (164.2): `exhaust` ([E]: Add
 * [1]) or `recycle` (Recycle this: Add [C]). Add abilities resolve at once,
 * with no chain item and no priority change (430.2).
 */
export const activateRuneIntent = z.object({
  ...base,
  type: z.literal("activateRune"),
  runeId: z.string().min(1),
  ability: z.enum(["exhaust", "recycle"]),
});

export const cardInstanceIdSchema = z.string().min(1).transform(cardInstanceId);

/**
 * 117.1–117.3: set aside up to 2 cards from hand, draw as many, then recycle
 * the set-aside cards. An empty list keeps the hand.
 */
export const mulliganIntent = z.object({
  ...base,
  type: z.literal("mulligan"),
  cardIds: z
    .array(cardInstanceIdSchema)
    .max(MAX_MULLIGAN)
    .refine((ids) => new Set(ids).size === ids.length, "cardIds must not repeat a card"),
});

/**
 * 118, 302: the First Player starts turn 1 once both mulligans are done. The
 * turn then walks on its own to the First Player's Main Phase.
 */
export const startGameIntent = z.object({ ...base, type: z.literal("startGame") });

/**
 * 316.9: the Turn Player declares the end of their turn, in the Main Phase in
 * a Neutral Open State. The Ending Phase runs and the next turn walks on its
 * own to the next player's Main Phase.
 */
export const endTurnIntent = z.object({ ...base, type: z.literal("endTurn") });

/**
 * 338.1.b, 339: the player with Priority passes it. Once every player has
 * passed in sequence, the newest item on the chain resolves (340).
 */
export const passPriorityIntent = z.object({ ...base, type: z.literal("passPriority") });

export const intentSchema = z.discriminatedUnion("type", [
  concedeIntent,
  activateRuneIntent,
  mulliganIntent,
  startGameIntent,
  endTurnIntent,
  passPriorityIntent,
]);

export type Intent = z.infer<typeof intentSchema>;
export type IntentType = Intent["type"];
export type IntentOf<T extends IntentType> = Extract<Intent, { type: T }>;
/** What callers may submit: the schema input. */
export type IntentInput = z.input<typeof intentSchema>;
