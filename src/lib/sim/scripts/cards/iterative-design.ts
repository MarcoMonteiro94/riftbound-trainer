import type { CardScript } from "../schema";

/** "Play a 3 :rb_might: Mech unit token. [Flow] :rb_energy_2::rb_rune_mind:." */
export const ITERATIVE_DESIGN: CardScript = {
  name: "Iterative Design",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 2, power: ["mind"] } }],
  effect: { kind: "playToken", token: "Mech", count: 1, location: "chosen" },
};
