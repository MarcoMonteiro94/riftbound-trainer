import type { CardScript } from "../schema";

/** "[Action]. Kill all gear." */
export const THERMO_BEAM: CardScript = {
  name: "Thermo Beam",
  abilities: [],
  effect: { kind: "kill", target: { type: "gear" } },
};
