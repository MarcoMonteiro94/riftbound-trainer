import type { CardScript } from "../schema";

/**
 * "[Deflect]. When you choose or ready me, give me +1 :rb_might: this turn."
 * Both events trigger separately; only the controller's choices and readies
 * count.
 */
export const IRELIA_FERVENT: CardScript = {
  name: "Irelia - Fervent",
  abilities: [
    {
      id: "onChosenGiveMight",
      kind: "triggered",
      trigger: { event: "targeted", player: "you", filter: { self: true } },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
    {
      id: "onReadiedGiveMight",
      kind: "triggered",
      trigger: { event: "readied", player: "you", filter: { self: true } },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
  keywords: [{ id: "deflect" }],
};
