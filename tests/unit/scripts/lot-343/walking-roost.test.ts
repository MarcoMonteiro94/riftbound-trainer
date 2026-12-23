import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordsOf } from "@/lib/sim/engine";
import { stepSchema } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const roost = free("Walking Roost");
const poro = free("Daring Poro");
const defs = defsOf(roost, poro);

describe("Walking Roost: [Deflect]. When you play me, choose an opponent. They play a 1 Might Bird unit token with [Deflect].", () => {
  it("is registered with Deflect and the opponent token-play effect", () => {
    expect(CARD_SCRIPTS["Walking Roost"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Walking Roost"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          {
            kind: "playToken",
            token: "Bird",
            count: 1,
            location: "chosen",
            actor: { boundPlayer: { bound: "opp" } },
            keywords: [{ id: "deflect" }],
          },
        ],
      },
    });
    expect(
      stepSchema.safeParse({
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "chosen",
        actor: { boundPlayer: { bound: "opp" } },
      }).success,
    ).toBe(true);
  });

  it("makes the opponent play the 1 Might Bird token with Deflect at their Base", () => {
    const game = makeGame({ p1: { hand: [roost.id] }, p2: { base: [] } }, defs);
    const [roostId] = namedIn(game, "p1", "hand", roost.id);
    game.play(roost.id);
    resolveAll(game);
    expect(game.state.cards[roostId!]).toBeUndefined();
    const [playedRoost] = namedIn(game, "p1", "base", roost.id);
    expect(playedRoost).toBeDefined();
    expect(hasKeyword(game.state, game.defs, playedRoost!, "deflect", providers)).toBe(true);
    const birds = namedIn(game, "p2", "base", "token:Bird");
    expect(birds).toHaveLength(1);
    const bird = birds[0]!;
    expect(namedIn(game, "p1", "base", "token:Bird")).toHaveLength(0);
    expect(game.state.cards[bird]).toMatchObject({
      token: true,
      owner: "p2",
      controller: "p2",
      exhausted: true,
    });
    expect(keywordsOf(game.state, game.defs, bird, providers)).toContainEqual({
      id: "deflect",
      value: 1,
    });
  });
});
