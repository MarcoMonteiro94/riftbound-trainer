import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I move to a battlefield, give me +2 Might this turn.
export const PENDULUM_BLADE: CardScript = {
  name: "Pendulum Blade",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
  effectText: [
    {
      id: "attachedMoveMight",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
