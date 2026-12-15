import type { CardScript } from "../schema";

/**
 * "When you play this, banish all units from your trash. [E]: Play a unit
 * banished with this. (You must pay its costs.)"
 */
export const CURSED_SARCOPHAGUS: CardScript = {
  name: "Cursed Sarcophagus",
  abilities: [
    {
      id: "onPlayBanishTrashUnits",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "banish",
            target: { type: "unit", zone: "trash", controller: "friendly" },
            bind: "banished",
          },
          { kind: "linkObjects", linkId: "cursed", target: { bound: "banished" } },
        ],
      },
    },
    {
      id: "playBanishedUnit",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "readLinked", linkId: "cursed", bind: "banished" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { type: "unit", in: { bound: "banished" } },
          },
        ],
      },
    },
  ],
};
