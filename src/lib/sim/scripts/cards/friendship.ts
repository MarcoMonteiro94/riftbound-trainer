import type { CardScript } from "../schema";

const TAGS = ["Bird", "Cat", "Dog", "Poro"] as const;

const tagMight = (tag: (typeof TAGS)[number]): NonNullable<CardScript["effect"]> => ({
  kind: "if",
  condition: {
    kind: "count",
    filter: { type: "unit", controller: "friendly", tags: [tag] },
    compare: { op: "gte", value: 1 },
  },
  then: {
    kind: "giveMight",
    target: { bound: "unit" },
    amount: 1,
    duration: "thisTurn",
  },
});

/**
 * "[Reaction]. Choose a unit. Give it +1 :rb_might: this turn for each of the
 * following tags among your units — Bird, Cat, Dog, and Poro."
 */
export const FRIENDSHIP: CardScript = {
  name: "Friendship",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      ...TAGS.map(tagMight),
    ],
  },
};
