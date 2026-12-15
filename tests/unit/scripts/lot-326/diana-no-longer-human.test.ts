import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const diana = free("Diana - No Longer Human");
const spell = free("Premonition");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(diana, spell, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Diana - No Longer Human: [Ambush]. When you play a spell, give me +2 Might this turn.", () => {
  it("is registered with Ambush and the spell trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Diana - No Longer Human")).toBe(true);
    expect(CARD_SCRIPTS["Diana - No Longer Human"]!.keywords).toEqual([{ id: "ambush" }]);
    const game = makeGame({ p1: { base: [diana.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", diana.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).toContain(
      "ambush",
    );
  });

  it("gives itself +2 Might this turn when its controller plays a spell", () => {
    const game = makeGame(
      {
        p1: {
          base: [diana.id],
          hand: [spell.id],
          mainDeck: [sergeant.id, sergeant.id, sergeant.id],
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", diana.id);
    game.play(spell.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(5);
  });

  it("does not trigger for an opponent's spell", () => {
    const game = makeGame(
      {
        p1: { base: [diana.id] },
        p2: { hand: [spell.id], mainDeck: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const [unit] = namedIn(game, "p1", "base", diana.id);
    game.play(spell.id, { seat: "p2" });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(3);
  });
});
