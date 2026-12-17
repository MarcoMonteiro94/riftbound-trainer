import { z } from "zod";

import {
  CARD_SUPERTYPES,
  CARD_TYPES,
  DOMAINS,
  FILTER_ZONES,
  KEYWORD_IDS,
  type ObjectFilter,
} from "@/lib/sim/engine";

import { numberComparisonSchema } from "./amount";
import { boundRefSchema, nameSchema } from "./primitives";
import { objectValueRefSchema } from "./amount";

const cardTypeSchema = z.enum([...CARD_TYPES, "ability"]);

const boundComparisonSchema = z.strictObject({
  op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
  bound: boundRefSchema,
  offset: z.number().int().optional(),
});

const filterFields = () => ({
  type: z.union([cardTypeSchema, z.array(cardTypeSchema).min(1)]).optional(),
  supertype: z.enum(CARD_SUPERTYPES).optional(),
  controller: z.enum(["friendly", "enemy"]).optional(),
  owner: z.enum(["friendly", "enemy"]).optional(),
  location: z.enum(["here", "hereBattlefield", "battlefield", "base"]).optional(),
  atEventBattlefield: z.literal(true).optional(),
  atEventLocation: z.enum(["from", "to", "either"]).optional(),
  notAtEventLocation: z.enum(["from", "to", "either"]).optional(),
  at: boundRefSchema.optional(),
  atLocationOf: boundRefSchema.optional(),
  zone: z.enum(FILTER_ZONES).optional(),
  name: nameSchema.optional(),
  defId: nameSchema.optional(),
  tags: z.array(nameSchema).min(1).optional(),
  namedTag: z.boolean().optional(),
  namedCard: z.boolean().optional(),
  domain: z.enum(DOMAINS).optional(),
  withinDomains: z.literal(true).optional(),
  movedThisTurn: z.boolean().optional(),
  atSourceBattlefield: z.literal(true).optional(),
  inCombat: z.boolean().optional(),
  inCombatWith: z.lazy(() => objectFilterSchema).optional(),
  chosenBy: z
    .strictObject({
      controller: z.enum(["friendly", "enemy"]).optional(),
      sourceType: z.enum(["spell", "ability"]).optional(),
      domain: z.enum(DOMAINS).optional(),
    })
    .optional(),
  inShowdown: z.boolean().optional(),
  attacking: z.boolean().optional(),
  role: z.enum(["attacker", "defender"]).optional(),
  alone: z.boolean().optional(),
  keyword: z.enum(KEYWORD_IDS).optional(),
  might: numberComparisonSchema.optional(),
  mightVsBound: boundComparisonSchema.optional(),
  mightBelowSource: z.literal(true).optional(),
  mighty: z.boolean().optional(),
  cost: numberComparisonSchema.optional(),
  costVsBound: boundComparisonSchema.optional(),
  costAtMostMightOf: objectValueRefSchema.optional(),
  costVsMight: z
    .strictObject({
      op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
      of: objectValueRefSchema.optional(),
      offset: z.number().int().optional(),
    })
    .optional(),
  powerCost: numberComparisonSchema.optional(),
  sameName: z.literal(true).optional(),
  costAtMostBound: boundRefSchema.optional(),
  powerCostAtMostBound: boundRefSchema.optional(),
  costBelowPoints: z.enum(["you", "opponent"]).optional(),
  exhausted: z.boolean().optional(),
  stunned: z.boolean().optional(),
  buffed: z.boolean().optional(),
  empowered: z.boolean().optional(),
  damaged: z.boolean().optional(),
  token: z.boolean().optional(),
  // No Contested: effects cannot read it (190.3.d); the strict object rejects it.
  battlefieldStatus: z.enum(["occupied", "uncontrolled", "open"]).optional(),
  occupied: z.boolean().optional(),
  occupiedByUnits: z.enum(["friendly", "enemy"]).optional(),
  totalMightBelowSource: z.enum(["friendly", "enemy"]).optional(),
  playedTo: z.enum(["base", "battlefield"]).optional(),
  attached: z.boolean().optional(),
  attachedTo: objectValueRefSchema.optional(),
  hasAttached: objectValueRefSchema.optional(),
  equipped: z.boolean().optional(),
  sameControllerAs: boundRefSchema.optional(),
  conqueredThisTurn: z.boolean().optional(),
  playedFromHand: z.boolean().optional(),
  playedFrom: z
    .enum(["hand", "championZone", "facedown", "trash", "banishment", "mainDeck"])
    .optional(),
  playOrigin: z
    .enum(["hand", "championZone", "facedown", "trash", "banishment", "mainDeck"])
    .optional(),
  self: z.boolean().optional(),
  chosenChampion: z.boolean().optional(),
  in: boundRefSchema.optional(),
  chosen: z.lazy(() => objectFilterSchema).optional(),
  paidCost: numberComparisonSchema.optional(),
  paidPowerCost: numberComparisonSchema.optional(),
  not: objectFilterSchema.optional(),
  anyOf: z.array(objectFilterSchema).min(2).optional(),
});

export const objectFilterSchema: z.ZodType<ObjectFilter> = z.lazy(() =>
  z.strictObject(filterFields()),
);

export const replacementFilterSchema = z.lazy(() =>
  z.strictObject({ ...filterFields(), from: z.literal("mainDeck").optional() }),
);
