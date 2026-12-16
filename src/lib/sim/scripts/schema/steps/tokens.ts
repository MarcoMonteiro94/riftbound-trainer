import { z } from "zod";

import { COPY_DURATIONS, PLAYABLE_TOKEN_NAMES, cardInstanceId } from "@/lib/sim/engine";
import { amountSchema } from "../amount";
import { keywordInstanceSchema } from "../keyword";
import { objectRefSchema } from "./status";
import { nameSchema, playerExprSchema } from "../primitives";

const instruction = {
  token: z.enum(PLAYABLE_TOKEN_NAMES),
  count: amountSchema,
  location: z.union([
    z.enum(["base", "here", "chosen", "chosenBattlefield", "eventBattlefield"]),
    z.strictObject({ kind: z.literal("base"), seat: z.enum(["p1", "p2"]) }),
    z.strictObject({ kind: z.literal("battlefield"), id: nameSchema.transform(cardInstanceId) }),
    z.strictObject({ eventLocation: z.enum(["from", "to"]) }),
    z.strictObject({ bound: nameSchema }),
  ]),
  actor: playerExprSchema.optional(),
  exhausted: z.boolean().optional(),
  copyFrom: objectRefSchema.optional(),
  keywords: z.array(keywordInstanceSchema).optional(),
};

export const TOKEN_STEP_SCHEMAS = [
  z.strictObject({ ...instruction, kind: z.literal("playToken"), bind: nameSchema.optional() }),
  z.strictObject({ ...instruction, kind: z.literal("createToken"), bind: nameSchema.optional() }),
  z.strictObject({
    kind: z.literal("copyTraits"),
    target: objectRefSchema,
    from: objectRefSchema,
    duration: z.enum(COPY_DURATIONS).optional(),
    bind: nameSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("copyRulesText"),
    target: objectRefSchema,
    from: objectRefSchema,
    duration: z.enum(COPY_DURATIONS).optional(),
    bind: nameSchema.optional(),
  }),
] as const;
