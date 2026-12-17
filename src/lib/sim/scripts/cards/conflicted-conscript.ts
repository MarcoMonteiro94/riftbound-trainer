import type { CardScript } from "../schema";

/**
 * "When I enter → Pick one — • Put a +1 Might counter on me. • Create a 1 Might Ionian unit token
 * here." "When I enter" is read as the play trigger.
 */
export const CONFLICTED_CONSCRIPT: CardScript = {
  name: "Conflicted Conscript",
  abilities: [
    {
      id: "onEnterPickOne",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "addCounter", target: "self", counter: "might", amount: 1 },
          { kind: "createToken", token: "Ionian", count: 1, location: "here" },
        ],
      },
    },
  ],
};
