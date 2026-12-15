import type { CardScript } from "../schema";

/** "[Equip] [1][fury] ([1][fury]: Attach this to a unit you control.)" */
export const SKYFALL_OF_AREION: CardScript = {
  name: "Skyfall of Areion",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["fury"] } }],
};
