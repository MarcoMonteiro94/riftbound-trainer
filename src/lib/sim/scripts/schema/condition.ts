import { z } from "zod";

import type { Condition } from "@/lib/sim/engine";

import { numberComparisonSchema } from "./amount";
import { objectFilterSchema } from "./filter";
import { nameSchema } from "./primitives";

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
    z.strictObject({ kind: z.literal("source"), filter: objectFilterSchema }),
    z.strictObject({ kind: z.literal("turn"), whose: z.enum(["yours", "opponents"]) }),
    z.strictObject({ kind: z.literal("bound"), bound: nameSchema }),
  ]),
);
