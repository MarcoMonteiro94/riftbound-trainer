import type { CardScript } from "../schema";

/** "Recycle 3 from your trash, :rb_energy_1:, :rb_exhaust:: Draw 1." */
export const GARBAGE_GRABBER: CardScript = {
  name: "Garbage Grabber",
  abilities: [
    {
      id: "recycleDraw",
      kind: "activated",
      cost: { recycleFromTrash: { count: 3 }, energy: 1, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
