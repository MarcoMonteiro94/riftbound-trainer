import type { CardScript } from "../schema";

import { GOLD_BUFF } from "./gold-buff";

/** Gold token gear: "[Reaction], Kill this, :rb_exhaust:: [Add] :rb_rune_rainbow:." Same ability as the other Gold prints. */
export const GOLD_MECH: CardScript = { ...GOLD_BUFF, name: "Gold // Mech" };
