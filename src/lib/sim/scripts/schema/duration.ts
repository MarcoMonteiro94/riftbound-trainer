import { z } from "zod";

import { DURATIONS, type Duration } from "@/lib/sim/engine";

export const durationSchema = z.enum(DURATIONS) satisfies z.ZodType<Duration>;
