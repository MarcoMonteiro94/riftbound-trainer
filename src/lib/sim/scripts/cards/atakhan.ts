import type { CardScript } from "../schema";

/**
 * E1 part of Atakhan: "You may kill a friendly unit as an additional cost to play me. If you do,
 * I cost [1] less for each Energy it costs and [order] less for each Power it costs."
 *
 * The attack trigger ("the defender must kill one of their units here") chooses for the opponent
 * and is not scripted yet (E9); the module stays out of `CARD_SCRIPT_MODULES` until then.
 */
export const ATAKHAN: CardScript = {
  name: "Atakhan",
  abilities: [],
  keywords: [{ id: "ganking" }],
  additionalCosts: [
    {
      id: "kill",
      optional: true,
      cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
      paid: [
        { discount: { component: "energy", fromPaid: "energy" } },
        { discount: { component: "power", fromPaid: "power" } },
      ],
    },
  ],
};
