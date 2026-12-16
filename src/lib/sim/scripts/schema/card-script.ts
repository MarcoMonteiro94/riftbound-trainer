import { z } from "zod";

import { abilitySchema } from "./ability";
import { additionalCostSchema } from "./cost";
import { keywordInstanceSchema } from "./keyword";
import { nameSchema } from "./primitives";
import { stepSchema } from "./step";
import { chooseNameStepSchema } from "./steps/names";

/**
 * A card's behaviour, keyed by card name: its printed abilities and keywords
 * and, for a spell, the instructions it executes when it resolves (359.3.d,
 * `CardDefinition.effect`).
 */
export const cardScriptSchema = z.strictObject({
  name: nameSchema,
  abilities: z.array(abilitySchema),
  effectText: z.array(abilitySchema).optional(),
  mightBonus: z.number().int().optional(),
  effect: stepSchema.optional(),
  /** "As you play me": a naming choice made in step 2, before entering the board. */
  asPlayed: chooseNameStepSchema.optional(),
  keywords: z.array(keywordInstanceSchema).min(1).optional(),
  additionalCosts: z.array(additionalCostSchema).min(1).optional(),
  anyNumberOfBuffs: z.literal(true).optional(),
  /** "I can be [Empowered] up to N times" (442, 828). */
  empowerLimit: z.number().int().positive().optional(),
  /** "Your deck can have any number of cards named …" (103.3.b). */
  anyNumberOfCopies: z.literal(true).optional(),
});

export type CardScript = z.infer<typeof cardScriptSchema>;
