import type { CardScript } from "../schema";

/** Buff marker: "A unit may have no more than one buff at a time." The engine enforces it (703); nothing to script. */
export const BUFF_TOKEN: CardScript = {
  name: "Buff",
  abilities: [],
};
