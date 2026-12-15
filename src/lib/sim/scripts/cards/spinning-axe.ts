import type { CardScript } from "../schema";

/**
 * "[Quick-Draw]. [Equip] :rb_rune_rainbow:. [Temporary]." Quick-Draw comes from
 * the catalog's printed timing keywords; Temporary is a keyword the engine
 * derives, and attached Equipment text is Inactive (135.4), so it only kills
 * the Axe while unattached.
 */
export const SPINNING_AXE: CardScript = {
  name: "Spinning Axe",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["A"] } }, { id: "temporary" }],
};
