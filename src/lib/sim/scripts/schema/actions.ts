import { z } from "zod";
import { boundRefSchema } from "./primitives";

import { BOARD_STEP_SCHEMAS } from "./steps/board";
import { CHAIN_STEP_SCHEMAS } from "./steps/chain";
import { DELAYED_STEP_SCHEMAS } from "./steps/delayed";
import { RESOURCE_STEP_SCHEMAS } from "./steps/resources";
import { STATUS_STEP_SCHEMAS } from "./steps/status";
import { ZONE_STEP_SCHEMAS } from "./steps/zones";
import { HIDDEN_STEP_SCHEMAS } from "./steps/hidden";
import { TARGET_STEP_SCHEMAS } from "./steps/targets";
import { TOKEN_STEP_SCHEMAS } from "./steps/tokens";
import { TURN_STEP_SCHEMAS } from "./steps/turns";
import { GAME_STEP_SCHEMAS } from "./steps/game";
import { grantPlayFromStepSchema, playCardFromStepSchema } from "./steps/play-card-from";
import { NAME_STEP_SCHEMAS } from "./steps/names";

const attachmentRef = z.union([z.literal("self"), boundRefSchema]);

/**
 * Schemas of the action steps (draw, kill, buff…). Each issue that adds an
 * action kind to `StepKinds` appends its strict schema here; `stepSchema`
 * unions them with the control nodes.
 */
export const ACTION_STEP_SCHEMAS = [
  ...STATUS_STEP_SCHEMAS,
  ...ZONE_STEP_SCHEMAS,
  ...HIDDEN_STEP_SCHEMAS,
  ...NAME_STEP_SCHEMAS,
  ...TARGET_STEP_SCHEMAS,
  ...RESOURCE_STEP_SCHEMAS,
  ...CHAIN_STEP_SCHEMAS,
  ...DELAYED_STEP_SCHEMAS,
  ...BOARD_STEP_SCHEMAS,
  z.strictObject({ kind: z.literal("attach"), card: attachmentRef, to: attachmentRef }),
  z.strictObject({ kind: z.literal("detach"), card: attachmentRef }),
  z.strictObject({ kind: z.literal("weaponmaster"), card: boundRefSchema }),
  ...TOKEN_STEP_SCHEMAS,
  playCardFromStepSchema,
  grantPlayFromStepSchema,
  ...TURN_STEP_SCHEMAS,
  ...GAME_STEP_SCHEMAS,
] as const satisfies readonly z.ZodObject[];
