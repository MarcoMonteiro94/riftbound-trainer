import type { CardScript } from "../schema";

/**
 * "As you play me, choose Bird, Cat, Dog, or Poro. I gain that tag.
 * When I conquer or hold, score 1 point if your units have all of the
 * following tags among them — Bird, Cat, Dog, and Poro."
 *
 * The chosen tag is stored on the permanent (`asPlayed` persist "tag"), so it
 * counts in the tag filter of the trigger's conditions and moves with it.
 */
export const IVERN_FRIEND_TO_ALL: CardScript = {
  name: "Ivern - Friend to All",
  abilities: [
    {
      id: "onScoreAllTags",
      kind: "triggered",
      trigger: {
        event: "scored",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: (["Bird", "Cat", "Dog", "Poro"] as const).map((tag) => ({
            kind: "count" as const,
            filter: { type: "unit" as const, controller: "friendly" as const, tags: [tag] },
            compare: { op: "gte" as const, value: 1 },
          })),
        },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
  asPlayed: {
    kind: "chooseName",
    options: ["Bird", "Cat", "Dog", "Poro"],
    among: "tag",
    bind: "tag",
    persist: "tag",
  },
};
