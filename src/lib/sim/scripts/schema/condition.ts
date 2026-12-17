import { z } from "zod";

import {
  ATTRIBUTE_NAMES,
  CARD_TYPES,
  GAME_PHASES,
  TURN_COUNTER_EVENTS,
  type Condition,
} from "@/lib/sim/engine";

import { numberComparisonSchema } from "./amount";
import { objectFilterSchema } from "./filter";
import { boundRefSchema, nameSchema } from "./primitives";

const playOriginSchema = z.enum([
  "hand",
  "championZone",
  "facedown",
  "trash",
  "banishment",
  "mainDeck",
]);

const whoseSchema = z.enum(["you", "opponent"]);

const objectValueRefSchema = z.union([z.literal("self"), boundRefSchema]);

const attributeOperandSchema = z.union([
  z.number().int(),
  z.strictObject({
    attribute: z.enum(ATTRIBUTE_NAMES),
    of: objectValueRefSchema,
    counter: nameSchema.optional(),
  }),
]);

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("all"), conditions: z.array(conditionSchema).min(2) }),
    z.strictObject({ kind: z.literal("any"), conditions: z.array(conditionSchema).min(2) }),
    z.strictObject({ kind: z.literal("not"), condition: conditionSchema }),
    z.strictObject({
      kind: z.literal("count"),
      filter: objectFilterSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("countAtLocation"),
      filter: objectFilterSchema,
      compare: numberComparisonSchema,
      atLocationOf: boundRefSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("battlefieldWithUnits"),
      whose: whoseSchema,
      filter: objectFilterSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("sumMight"),
      filter: objectFilterSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("countCompare"),
      left: objectFilterSchema,
      right: objectFilterSchema,
      op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
    }),
    z.strictObject({ kind: z.literal("source"), filter: objectFilterSchema }),
    z.strictObject({ kind: z.literal("showdown") }),
    z.strictObject({ kind: z.literal("united"), whose: whoseSchema }),
    z.strictObject({ kind: z.literal("combat") }),
    z.strictObject({
      kind: z.literal("eventPlayerTurn"),
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("turnsStarted"),
      whose: whoseSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("eventSourceType"),
      sourceType: z.enum(["spell", "ability"]),
    }),
    z.strictObject({ kind: z.literal("eventBy"), whose: whoseSchema }),
    z.strictObject({ kind: z.literal("eventAmount"), compare: numberComparisonSchema }),
    z.strictObject({ kind: z.literal("eventChooses"), value: z.boolean() }),
    z.strictObject({
      kind: z.literal("eventPlayerIs"),
      player: whoseSchema,
    }),
    z.strictObject({ kind: z.literal("boundMightBelowSource"), bound: nameSchema }),
    z.strictObject({ kind: z.literal("turn"), whose: z.enum(["yours", "opponents"]) }),
    z.strictObject({
      kind: z.literal("phase"),
      phase: z.enum(GAME_PHASES),
      whose: whoseSchema.optional(),
    }),
    z.strictObject({ kind: z.literal("bound"), bound: nameSchema }),
    z.strictObject({
      kind: z.literal("boundIs"),
      bound: nameSchema,
      value: z.union([z.string(), z.number()]),
    }),
    z.strictObject({
      kind: z.literal("attributeCompare"),
      left: attributeOperandSchema,
      op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
      right: attributeOperandSchema,
    }),
    z.strictObject({ kind: z.literal("dealtLethal"), bound: nameSchema }),
    z.strictObject({ kind: z.literal("paidAdditional"), id: nameSchema.optional() }),
    z.strictObject({
      kind: z.literal("handSize"),
      whose: whoseSchema,
      compare: numberComparisonSchema,
      excludingEvent: z.literal(true).optional(),
    }),
    z.strictObject({ kind: z.literal("runeDeckEmpty"), whose: whoseSchema }),
    z.strictObject({
      kind: z.literal("points"),
      whose: whoseSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("withinVictoryScore"),
      whose: whoseSchema,
      distance: z.number().int().nonnegative(),
    }),
    z.strictObject({ kind: z.literal("youPlayedAnotherCardThisTurn") }),
    z.strictObject({ kind: z.literal("sourceEmpowered") }),
    z.strictObject({ kind: z.literal("boundEmpowered"), bound: nameSchema }),
    z.strictObject({ kind: z.literal("boundBuffed"), bound: nameSchema }),
    z.strictObject({
      kind: z.literal("empowerTimes"),
      of: objectValueRefSchema.optional(),
      compare: numberComparisonSchema,
    }),
    z.strictObject({ kind: z.literal("sourceBuffed") }),
    z.strictObject({ kind: z.literal("attachedThisTurn") }),
    z.strictObject({
      kind: z.literal("hasBeenDealtDamageThisTurn"),
      of: objectValueRefSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("unitDiedThisTurn"),
      whose: whoseSchema,
      during: z.literal("beginningPhase").optional(),
    }),
    z.strictObject({ kind: z.literal("controlEventBattlefield"), whose: whoseSchema }),
    z.strictObject({ kind: z.literal("controlSourceBattlefield"), whose: whoseSchema }),
    z.strictObject({ kind: z.literal("playedToBattlefieldThisTurn"), whose: whoseSchema }),
    z.strictObject({ kind: z.literal("attacker") }),
    z.strictObject({ kind: z.literal("xp"), whose: whoseSchema, compare: numberComparisonSchema }),
    z.strictObject({
      kind: z.literal("movedTimesThisTurn"),
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("combatResult"),
      result: z.enum(["win", "lose", "noResult"]),
    }),
    z.strictObject({
      kind: z.literal("excessDamageAssigned"),
      whose: whoseSchema,
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("playOrigin"),
      origin: playOriginSchema,
      different: z.literal(true).optional(),
    }),
    z.strictObject({
      kind: z.literal("playedThisTurn"),
      whose: whoseSchema,
      type: z.enum(CARD_TYPES).optional(),
      token: z.boolean().optional(),
      tag: z.string().min(1).optional(),
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("chosenCount"),
      whose: whoseSchema,
      target: z
        .strictObject({
          type: z.union([z.enum(CARD_TYPES), z.array(z.enum(CARD_TYPES)).min(1)]).optional(),
          controller: z.enum(["friendly", "enemy"]).optional(),
        })
        .optional(),
      source: z.enum(["spell", "unitAbility", "spellOrUnitAbility"]).optional(),
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("spentAtLeast"),
      whose: whoseSchema,
      resource: z.enum(["energy", "power"]).optional(),
      on: z.enum(["any", "spell"]).optional(),
      compare: numberComparisonSchema,
    }),
    z.strictObject({
      kind: z.literal("firstTime"),
      event: z.enum(TURN_COUNTER_EVENTS),
      whose: whoseSchema,
      perTurn: z.enum(["turn", "yourTurn"]).optional(),
    }),
    z.strictObject({
      kind: z.literal("turnCounter"),
      event: z.enum(TURN_COUNTER_EVENTS),
      whose: whoseSchema,
      perTurn: z.enum(["turn", "yourTurn"]).optional(),
      compare: numberComparisonSchema,
    }),
  ]),
);
