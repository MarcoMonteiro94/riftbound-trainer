import type { CardScript } from "../schema";

/** "Play two 1 Might Tentacle unit tokens from Bilgewater. [Flow] [3]." */
export const UP_FROM_THE_DEEP: CardScript = {
  name: "Up from the Deep",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 3 } }],
  effect: { kind: "playToken", token: "Tentacle", count: 2, location: "chosen" },
};
