import type { CardScript } from "../schema";

/** ":rb_energy_1:, :rb_exhaust:: Play a 1 :rb_might: Recruit unit token." */
export const VIKTOR_HERALD_OF_THE_ARCANE: CardScript = {
  name: "Viktor - Herald of the Arcane",
  abilities: [
    {
      id: "playRecruit",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "chosen" },
    },
  ],
};
