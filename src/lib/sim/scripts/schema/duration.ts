import { z } from "zod";

import { DURATIONS, EFFECT_DURATIONS, type Duration, type EffectDuration } from "@/lib/sim/engine";

export const durationSchema = z.enum(DURATIONS) satisfies z.ZodType<Duration>;

/** The durations a stored effect can end with (`EffectDuration`). */
export const effectDurationSchema = z.enum(EFFECT_DURATIONS) satisfies z.ZodType<EffectDuration>;
