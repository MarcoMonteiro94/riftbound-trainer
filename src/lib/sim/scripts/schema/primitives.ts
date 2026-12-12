import { z } from "zod";

import type { BoundRef } from "@/lib/sim/engine";

/** A binding name, an ability id, a card name: non-empty, trimmed. */
export const nameSchema = z.string().trim().min(1);

export const boundRefSchema = z.strictObject({ bound: nameSchema }) satisfies z.ZodType<BoundRef>;
