import type { CardScript } from "../schema";

/**
 * "If you would play a unit token to a location while I'm at a battlefield,
 * you may play a 3 Might Mech unit token to that same location instead."
 */
export const HEIMERDINGER_ACADEMY_INSTRUCTOR: CardScript = {
  name: "Heimerdinger - Academy Instructor",
  abilities: [
    {
      id: "replaceUnitTokenWithMech",
      kind: "replacement",
      event: "playToken",
      filter: { type: "unit", token: true, controller: "friendly" },
      condition: { kind: "source", filter: { location: "hereBattlefield" } },
      mode: "as",
      may: true,
      replaceWith: [{ kind: "modifyPlayToken", token: "Mech" }],
    },
  ],
};
