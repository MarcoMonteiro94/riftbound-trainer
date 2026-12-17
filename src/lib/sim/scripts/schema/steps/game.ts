import { z } from "zod";

import { BATTLEFIELD_TOKEN_NAMES, type StepKinds } from "@/lib/sim/engine";

import { nameSchema } from "../primitives";
import { objectRefSchema } from "./status";

/*
 * Schemas of the E7 rule/state steps (`engine/dsl/steps/game.ts`, #299):
 * win the game, add a battlefield token, replace a battlefield, return the
 * Chosen Champion to an empty Champion Zone.
 */

const bind = nameSchema.optional();

export const winTheGameStepSchema = z.strictObject({
  kind: z.literal("winTheGame"),
  player: z.enum(["you", "opponent"]).optional(),
  bind,
}) satisfies z.ZodType<StepKinds["winTheGame"]>;

export const addBattlefieldTokenStepSchema = z.strictObject({
  kind: z.literal("addBattlefieldToken"),
  token: z.enum(BATTLEFIELD_TOKEN_NAMES),
  ifAbsent: z.literal(true).optional(),
  bind,
}) satisfies z.ZodType<StepKinds["addBattlefieldToken"]>;

export const replaceBattlefieldStepSchema = z.strictObject({
  kind: z.literal("replaceBattlefield"),
  token: z.enum(BATTLEFIELD_TOKEN_NAMES),
  target: objectRefSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["replaceBattlefield"]>;

export const returnToChampionZoneStepSchema = z.strictObject({
  kind: z.literal("returnToChampionZone"),
  target: objectRefSchema,
  bind,
}) satisfies z.ZodType<StepKinds["returnToChampionZone"]>;

export const restoreBattlefieldStepSchema = z.strictObject({
  kind: z.literal("restoreBattlefield"),
  target: objectRefSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["restoreBattlefield"]>;

export const borrowLegendStepSchema = z.strictObject({
  kind: z.literal("borrowLegend"),
  target: objectRefSchema,
  bind,
}) satisfies z.ZodType<StepKinds["borrowLegend"]>;

export const GAME_STEP_SCHEMAS = [
  borrowLegendStepSchema,
  restoreBattlefieldStepSchema,
  winTheGameStepSchema,
  addBattlefieldTokenStepSchema,
  replaceBattlefieldStepSchema,
  returnToChampionZoneStepSchema,
] as const;
