import type { z } from "zod";

import { STATUS_STEP_SCHEMAS } from "./steps/status";
import { ZONE_STEP_SCHEMAS } from "./steps/zones";

/**
 * Schemas of the action steps (draw, kill, buff…). Each issue that adds an
 * action kind to `StepKinds` appends its strict schema here; `stepSchema`
 * unions them with the control nodes.
 */
export const ACTION_STEP_SCHEMAS = [
  ...STATUS_STEP_SCHEMAS,
  ...ZONE_STEP_SCHEMAS,
] as const satisfies readonly z.ZodObject[];
