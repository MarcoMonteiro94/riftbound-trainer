import type { Ability } from "@/lib/sim/engine";

/**
 * "You may play me to an open battlefield.": a permission over the card's own Location (355.2.b),
 * read while it is in the hand and while it is played; an open battlefield has no units and no
 * controller (170.11.c).
 */
export const PLAY_TO_OPEN_BATTLEFIELD: Ability = {
  id: "playToOpenBattlefield",
  kind: "passive",
  effects: [
    {
      affects: "self",
      op: { kind: "permission", toLocation: "battlefield", openOnly: true, types: ["unit"] },
      duration: "whileSourceOnBoard",
    },
  ],
};
