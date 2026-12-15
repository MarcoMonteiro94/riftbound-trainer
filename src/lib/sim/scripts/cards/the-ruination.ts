import type { CardScript } from "../schema";

/** "Kill all units." */
export const THE_RUINATION: CardScript = {
  name: "The Ruination",
  abilities: [],
  effect: { kind: "kill", target: { type: "unit" } },
};
