import type { CardScript } from "../schema";

/** "Ready your units." */
export const ON_THE_HUNT: CardScript = {
  name: "On the Hunt",
  abilities: [],
  effect: { kind: "ready", target: { type: "unit", controller: "friendly" } },
};
