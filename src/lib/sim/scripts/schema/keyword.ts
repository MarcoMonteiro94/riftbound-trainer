import { z } from "zod";

import { KEYWORD_IDS, KEYWORDS, type KeywordId, type KeywordInstance } from "@/lib/sim/engine";

import { abilitySchema } from "./ability";
import { costSchema } from "./cost";

export const keywordIdSchema = z.enum(KEYWORD_IDS) satisfies z.ZodType<KeywordId>;

export const keywordInstanceSchema: z.ZodType<KeywordInstance> = z.lazy(() =>
  z
    .strictObject({
      id: keywordIdSchema,
      value: z.union([z.number().int().nonnegative(), costSchema]).optional(),
      ability: abilitySchema.optional(),
      alternativeCosts: z.array(costSchema).min(1).optional(),
    })
    .refine(
      // A summing keyword's value is a number (807.2, 809.2, 814.2, 823.2, 831.2).
      (keyword) => KEYWORDS[keyword.id].stacking !== "sum" || typeof keyword.value !== "object",
      { message: "a summing keyword takes a number, not a cost", path: ["value"] },
    )
    .refine(
      (keyword) =>
        KEYWORDS[keyword.id].class !== "dependent" ||
        (keyword.ability !== undefined && keyword.ability.kind !== "replacement"),
      {
        message: "A dependent keyword needs a passive, activated, or triggered ability",
        path: ["ability"],
      },
    )
    .refine((keyword) => keyword.id !== "level" || typeof keyword.value === "number", {
      message: "[Level] needs an XP threshold",
      path: ["value"],
    })
    .refine((keyword) => keyword.id !== "equip" || typeof keyword.value === "object", {
      message: "Equip needs a cost",
      path: ["value"],
    })
    .refine((keyword) => keyword.id !== "empower" || typeof keyword.value === "object", {
      message: "[Empower] needs a cost",
      path: ["value"],
    })
    .refine((keyword) => keyword.alternativeCosts === undefined || keyword.id === "empower", {
      message: "Only [Empower] takes alternative costs here",
      path: ["alternativeCosts"],
    })
    .refine(
      // 808.1.c: "[Deathknell] — [Effect]": the effect is a triggered ability.
      (keyword) => keyword.id !== "deathknell" || keyword.ability?.kind === "triggered",
      { message: "[Deathknell] needs a triggered ability with its effect", path: ["ability"] },
    ),
);
