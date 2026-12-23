import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: Play a Gold gear token exhausted. / Kill a friendly gear,
 * :rb_exhaust:: Play a 1 :rb_might: Recruit unit token. / Kill a friendly
 * unit, :rb_exhaust:: Play a 3 :rb_might: Mech unit token."
 */
export const WHIRLING_TWIRLIGIG: CardScript = {
  name: "Whirling Twirligig",
  abilities: [
    {
      id: "exhaustPlayGold",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
    {
      id: "killGearPlayRecruit",
      kind: "activated",
      cost: {
        exhaustSelf: true,
        kill: { filter: { type: "gear", controller: "friendly" } },
      },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "chosen" },
    },
    {
      id: "killUnitPlayMech",
      kind: "activated",
      cost: {
        exhaustSelf: true,
        kill: { filter: { type: "unit", controller: "friendly" } },
      },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "chosen" },
    },
  ],
};
