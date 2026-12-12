/**
 * Intents: the only way a match state changes.
 *
 * Every intent names the acting `seat` and may carry `expectedSeq`, the
 * `GameState.seq` the sender believes the match is at; a mismatch is rejected
 * as `stale_seq`. The schema is the validation boundary for intents coming
 * from the UI, the network or a JSON log. Later issues add intents to the union.
 */

import { z } from "zod";
import { SEATS } from "./types";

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

export const intentSchema = z.discriminatedUnion("type", [concedeIntent, activateRuneIntent]);

export type Intent = z.infer<typeof intentSchema>;
export type IntentType = Intent["type"];
export type IntentOf<T extends IntentType> = Extract<Intent, { type: T }>;
/** What callers may submit: the schema input. */
export type IntentInput = z.input<typeof intentSchema>;
