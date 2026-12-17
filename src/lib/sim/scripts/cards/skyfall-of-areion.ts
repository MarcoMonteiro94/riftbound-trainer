import type { CardScript } from "../schema";

/** "[Equip] [1][fury] ([1][fury]: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: my hold effects are also conquer effects, and vice versa.
export const SKYFALL_OF_AREION: CardScript = {
  name: "Skyfall of Areion",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["fury"] } }],
  effectText: [
    {
      id: "attachedEquateScoreMethods",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "equateScoreMethods" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
