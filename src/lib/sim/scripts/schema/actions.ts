import type { z } from "zod";

import { CHAIN_STEP_SCHEMAS } from "./steps/chain";
import { DELAYED_STEP_SCHEMAS } from "./steps/delayed";
import { RESOURCE_STEP_SCHEMAS } from "./steps/resources";
import { STATUS_STEP_SCHEMAS } from "./steps/status";
import { ZONE_STEP_SCHEMAS } from "./steps/zones";
import { TARGET_STEP_SCHEMAS } from "./steps/targets";

/**
 * Schemas of the action steps (draw, kill, buff…). Each issue that adds an
 * action kind to `StepKinds` appends its strict schema here; `stepSchema`
 * unions them with the control nodes.
 */
export const ACTION_STEP_SCHEMAS = [
  ...STATUS_STEP_SCHEMAS,
  ...ZONE_STEP_SCHEMAS,
  ...TARGET_STEP_SCHEMAS,
  ...RESOURCE_STEP_SCHEMAS,
  ...CHAIN_STEP_SCHEMAS,
  ...DELAYED_STEP_SCHEMAS,
] as const satisfies readonly z.ZodObject[];
