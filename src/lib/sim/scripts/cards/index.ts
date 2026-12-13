/** The validated registry of card scripts keyed by canonical card name. */

import { buildScriptMap, type ScriptMap } from "..";
import { CARD_SCRIPT_MODULES } from "./modules";

export { BASIC_RUNE_ABILITIES, BASIC_RUNE_SCRIPTS } from "./basic-runes";

export const CARD_SCRIPTS: ScriptMap = buildScriptMap(CARD_SCRIPT_MODULES);
