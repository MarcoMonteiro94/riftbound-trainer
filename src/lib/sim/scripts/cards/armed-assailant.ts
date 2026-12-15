import type { CardScript } from "../schema";

/** "[Accelerate] (You may pay [1][fury] as an additional cost to have me enter ready.) [Weaponmaster]" */
export const ARMED_ASSAILANT: CardScript = {
  name: "Armed Assailant",
  abilities: [],
  keywords: [{ id: "accelerate" }, { id: "weaponmaster" }],
};
