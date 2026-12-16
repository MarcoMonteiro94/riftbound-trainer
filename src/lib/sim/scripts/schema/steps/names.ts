import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

import { nameSchema, playerExprSchema } from "../primitives";

export const chooseNameStepSchema = z
  .strictObject({
    kind: z.literal("chooseName"),
    options: z.array(nameSchema).min(2).optional(),
    among: z.enum(["tag", "spell"]).optional(),
    chooser: playerExprSchema.optional(),
    bind: nameSchema,
    persist: z.enum(["tag", "namedTag", "namedCard"]).optional(),
  })
  .refine(
    (step) => step.options === undefined || new Set(step.options).size === step.options.length,
    {
      message: "chooseName options must be distinct",
      path: ["options"],
    },
  ) satisfies z.ZodType<StepKinds["chooseName"]>;

export const NAME_STEP_SCHEMAS = [chooseNameStepSchema] as const;
