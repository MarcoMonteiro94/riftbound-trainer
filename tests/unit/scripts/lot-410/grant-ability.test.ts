import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { decideYesNo, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const banner: CardDefinition = {
  id: "banner",
  name: "Test Banner",
  type: "gear",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const unit = free("Vanguard Sergeant");
const filler = free("Gust");
const defs = defsOf(banner, unit, filler);

const bannerScript = {
  name: "Test Banner",
  abilities: [
    {
      id: "grantedDrawTrigger",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: {
            kind: "grantAbility",
            ability: {
              id: "onPlayDraw",
              kind: "triggered",
              trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
              effect: { kind: "draw", amount: 1 },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};

describe("grantAbility on a triggered ability", () => {
  it("grants the triggered ability to matching cards and triggers it with real intents", () => {
    const game = makeGame(
      {
        p1: {
          base: [banner.id, unit.id],
          hand: [unit.id],
          mainDeck: Array<string>(5).fill(filler.id),
        },
        p2: { mainDeck: Array<string>(5).fill(filler.id) },
      },
      defs,
      [bannerScript],
    );
    expect(namedIn(game, "p1", "base", banner.id)).toHaveLength(1);
    game.play(unit.id);
    let guard = 0;
    while (game.state.pendingDecision !== null && guard < 10) {
      decideYesNo(game, true);
      resolveAll(game);
      guard += 1;
    }
    resolveAll(game);
    expect(game.state.players.p1.mainDeck.length).toBeLessThan(5);
  });
});
