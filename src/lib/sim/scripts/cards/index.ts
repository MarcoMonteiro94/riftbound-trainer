/**
 * The card scripts, one module per card (or per family of identical cards),
 * validated once into `CARD_SCRIPTS` keyed by card name.
 */

import { buildScriptMap, type ScriptMap } from "..";

import { BASIC_RUNE_SCRIPTS } from "./basic-runes";
import { NOXUS_HOPEFUL } from "./noxus-hopeful";

export { BASIC_RUNE_ABILITIES, BASIC_RUNE_SCRIPTS } from "./basic-runes";

export const CARD_SCRIPTS: ScriptMap = buildScriptMap([...BASIC_RUNE_SCRIPTS, NOXUS_HOPEFUL]);
