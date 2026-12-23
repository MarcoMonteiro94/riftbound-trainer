import type { CardScript } from "../schema";

/** "[Repeat] [2]. Play a 2 Might Sand Soldier unit token." (820, #61) */
export const DESERTS_CALL: CardScript = {
  name: "Desert's Call",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: { kind: "playToken", token: "Sand Soldier", count: 1, location: "chosen" },
};
