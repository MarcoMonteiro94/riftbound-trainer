import type { CardScript } from "../schema";

/** "[Reaction]. [Repeat] [2]. Draw 1." */
export const DOWNSTAGE_DRAMATICS: CardScript = {
  name: "Downstage Dramatics",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: { kind: "draw", amount: 1 },
};
