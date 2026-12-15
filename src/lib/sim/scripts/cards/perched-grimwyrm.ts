import type { CardScript } from "../schema";

/** "Play me only to a battlefield you conquered this turn. (You can't play me anywhere else.)" */
export const PERCHED_GRIMWYRM: CardScript = {
  name: "Perched Grimwyrm",
  abilities: [
    {
      id: "playToConqueredBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            conqueredThisTurn: true,
            only: true,
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
