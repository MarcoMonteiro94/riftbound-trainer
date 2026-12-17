/**
 * Intents: the only way a match state changes.
 *
 * Every intent names the acting `seat` and may carry `expectedSeq`, the
 * `GameState.seq` the sender believes the match is at; a mismatch is rejected
 * as `stale_seq`. The schema is the validation boundary for intents coming
 * from the UI, the network or a JSON log. Later issues add intents to the union.
 */

import { z } from "zod";
import { DUEL_BATTLEFIELDS_PER_PLAYER, MAX_MULLIGAN } from "./config";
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
 * 487.4: `seat` secretly picks which of its three battlefields to use, by its
 * position in the deck's list. Both seats may pick, in either order; once both
 * did, the picks are revealed and the coin toss runs (115).
 */
export const chooseBattlefieldIntent = z.object({
  ...base,
  type: z.literal("chooseBattlefield"),
  index: z
    .number()
    .int()
    .min(0)
    .max(DUEL_BATTLEFIELDS_PER_PLAYER - 1),
});

/** 115: the coin toss winner chooses to go first or second. */
export const chooseTurnOrderIntent = z.object({
  ...base,
  type: z.literal("chooseTurnOrder"),
  order: z.enum(["first", "second"]),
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

/**
 * 347.2: the player with Focus passes it during a Showdown, with an empty
 * chain. Once every player has passed in sequence the Showdown ends (347.2.a,
 * 348); otherwise the next player gains Focus (347.2.b).
 */
export const passFocusIntent = z.object({ ...base, type: z.literal("passFocus") });

/** One Add ability of a rune to activate while paying a cost (357.1.a, 430.3). */
export const runeActivationSchema = z.object({
  runeId: z.string().min(1),
  ability: z.enum(["exhaust", "recycle"]),
});
export type RuneActivation = z.infer<typeof runeActivationSchema>;

/**
 * Any other Add ability to activate while paying a cost (357.1.a, 430.3): a
 * gear's, a unit's or a legend's, named by its source and ability id.
 */
export const addActivationSchema = z.object({
  sourceId: z.string().min(1).transform(cardInstanceId),
  abilityId: z.string().min(1),
});

/** One entry of `payWith`: a rune's ability, or any source's Add ability. */
export const payWithEntrySchema = z.union([runeActivationSchema, addActivationSchema]);
export type PayWithEntry = z.infer<typeof payWithEntrySchema>;

/**
 * 355.2.a: where a unit is played. A Base is the player's own (the seat, if
 * given, must be theirs); a battlefield is named by its card's instance id.
 */
export const playLocationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("base"), seat: seatSchema.optional() }),
  z.object({ kind: z.literal("battlefield"), id: cardInstanceIdSchema }),
]);
export type PlayLocation = z.infer<typeof playLocationSchema>;

/**
 * 353–359: play a card from hand or the Champion Zone (108.3.d). `location`
 * is a unit's Location (355.2.a; the Base when omitted). `payWith` lists the
 * Add abilities (a rune's, or any source's with the right timing) activated,
 * in order, while paying the cost (357.1.a, 430.3) before the pool is
 * debited. A card with [Accelerate], [Repeat] or [Show Off] asks its optional
 * choices as `yesNo` decisions (355.1.a); a "yes" that adds a cost is paid by
 * the `decide` that answers it, so `payWith` then is not used (`optional-keywords.ts`).
 */
export const playCardIntent = z.object({
  ...base,
  type: z.literal("playCard"),
  cardId: cardInstanceIdSchema,
  location: playLocationSchema.optional(),
  payWith: z.array(payWithEntrySchema).optional(),
});

/**
 * 811.1.a, 422: hide `cardId` (a Hidden card in the hand or Champion Zone)
 * facedown at the battlefield `battlefieldId` (its card's instance id), paying
 * Hide's cost ([A] by default). `costChoice` picks a Base Cost when `hideCost`
 * effects offer alternatives (204.1.b); `payWith` lists the Add abilities
 * activated while paying, as in `playCard`.
 */
export const hideIntent = z.object({
  ...base,
  type: z.literal("hide"),
  cardId: cardInstanceIdSchema,
  battlefieldId: cardInstanceIdSchema,
  costChoice: z.number().int().min(0).optional(),
  payWith: z.array(payWithEntrySchema).optional(),
});

/**
 * 377–381, 399–407: activate the activated ability `abilityId` of `sourceId`.
 * `costChoice` picks the Base Cost when the ability lists several (204.1.b):
 * 0 is its `cost`, 1… its `alternativeCosts`. `payWith` lists the Add
 * abilities activated while paying (405, 357.1.a), as in `playCard`.
 */
export const activateAbilityIntent = z.object({
  ...base,
  type: z.literal("activateAbility"),
  sourceId: cardInstanceIdSchema,
  abilityId: z.string().min(1),
  costChoice: z.number().int().min(0).optional(),
  payWith: z.array(payWithEntrySchema).optional(),
});

/**
 * 412: `seat` answers the pending decision `decisionId`. Only the deciding
 * seat may answer; the answer is checked by the decision kind's schema and
 * `isLegal`. Allowed (with `concede`) while a decision is pending. A decision
 * that pays a cost (a trigger's "yes", 383.3.b) may carry `payWith`: rune Add
 * abilities activated, in order, while paying it (430.3), as in `playCard`.
 */
export const decideIntent = z.object({
  ...base,
  type: z.literal("decide"),
  decisionId: z.string().min(1),
  answer: z.unknown(),
  payWith: z.array(payWithEntrySchema).optional(),
});

/**
 * A Location (107.1, 197–200): a player's Base or a battlefield, named by its
 * card's instance id. Unlike `playLocationSchema` the Base names its seat: a
 * Move's Destination is spelled out, never defaulted.
 */
export const locationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("base"), seat: seatSchema }),
  z.object({ kind: z.literal("battlefield"), id: cardInstanceIdSchema }),
]);

/**
 * 144: Standard Move. `seat` Moves one or more of its ready units, each from
 * its own Origin, to one `destination`, exhausting them (144.2, 144.3).
 */
export const standardMoveIntent = z.object({
  ...base,
  type: z.literal("standardMove"),
  unitIds: z
    .array(cardInstanceIdSchema)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, "unitIds must not repeat a unit"),
  destination: locationSchema,
  payWith: z.array(payWithEntrySchema).optional(),
});

export const intentSchema = z.discriminatedUnion("type", [
  concedeIntent,
  activateRuneIntent,
  chooseBattlefieldIntent,
  chooseTurnOrderIntent,
  mulliganIntent,
  startGameIntent,
  endTurnIntent,
  passPriorityIntent,
  passFocusIntent,
  playCardIntent,
  hideIntent,
  activateAbilityIntent,
  decideIntent,
  standardMoveIntent,
]);

export type Intent = z.infer<typeof intentSchema>;
export type IntentType = Intent["type"];
export type IntentOf<T extends IntentType> = Extract<Intent, { type: T }>;
/** What callers may submit: the schema input. */
export type IntentInput = z.input<typeof intentSchema>;
