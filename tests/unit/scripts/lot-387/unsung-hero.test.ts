import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const hero = free("Unsung Hero");
const vengeance = free("Vengeance");
const gust = free("Gust");
const pump = {
  id: "pump",
  name: "pump",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "giveMight" as const,
    target: { type: "unit" as const, controller: "friendly" as const },
    amount: 3,
    duration: "thisTurn" as const,
  },
};
const defs = defsOf(hero, vengeance, gust, pump);

function killHero(game: Game, heroId: string) {
  game.play(vengeance.id);
  if (game.state.pendingDecision) game.decide([heroId]);
  resolveAll(game);
}

describe("Unsung Hero: [Deathknell] — If I was [Mighty], draw 2.", () => {
  it("is registered with the Deathknell trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Unsung Hero")).toBe(true);
    expect(CARD_SCRIPTS["Unsung Hero"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "source", filter: { mighty: true } },
        },
        effect: { kind: "draw", amount: 2 },
      },
    });
  });

  it("does not draw when it dies with less than 5 Might", () => {
    const game = makeGame(
      {
        p1: { base: [hero.id], hand: [vengeance.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [heroId] = namedIn(game, "p1", "base", hero.id);
    killHero(game, heroId!);
    expect(namedIn(game, "p1", "trash", hero.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(4);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("draws 2 when it was Mighty when it died", () => {
    const game = makeGame(
      {
        p1: {
          base: [hero.id],
          hand: [pump.id, vengeance.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    const [heroId] = namedIn(game, "p1", "base", hero.id);
    game.play(pump.id);
    resolveAll(game);
    killHero(game, heroId!);
    expect(namedIn(game, "p1", "trash", hero.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(3);
  });
});
