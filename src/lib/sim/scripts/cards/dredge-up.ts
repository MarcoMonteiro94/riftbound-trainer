import type { CardScript } from "../schema";

/** "Draw 1. [Flow] [2]." */
export const DREDGE_UP: CardScript = {
  name: "Dredge Up",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 2 } }],
  effect: { kind: "draw", amount: 1 },
};
