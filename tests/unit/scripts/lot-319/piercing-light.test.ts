import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  rune,
  type Game,
} from "./helpers";

const light = free("Piercing Light");
const brutish = free("Dunebreaker");
const defs = defsOf(light, brutish, rune);

function staged() {
  const game = makeGame(
    {
      p1: { hand: [light.id], runes: Array<string>(4).fill(rune.id) },
      p2: { base: [brutish.id, brutish.id], mainDeck: Array<string>(6).fill(brutish.id) },
    },
    defs,
  );
  const [first, second] = namedIn(game, "p2", "base", brutish.id);
  placeAt(game, 0, "p2", [first!]);
  return { game, first: first!, second: second! };
}

const damage = (game: Game, id: string) => game.state.cards[id as never]!.damage;

describe("Piercing Light: [Repeat] 2[fury]. Deal 2 to a unit at a battlefield, then 2 to up to one other unit.", () => {
  it("is registered with Repeat 2 Energy and one Fury power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Piercing Light")).toBe(true);
    expect(CARD_SCRIPTS["Piercing Light"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2, power: ["fury"] } },
    ]);
  });

  it("deals 2 to a battlefield unit and 2 to up to one other unit anywhere", () => {
    const { game, first, second } = staged();
    game.play(light.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game)).toEqual([second]);
    game.decide([second]);
    answer(game, false);
    resolveAll(game);
    expect(damage(game, first)).toBe(2);
    expect(damage(game, second)).toBe(2);
  });

  it("with no second target chosen, only the first unit is dealt 2", () => {
    const { game, first, second } = staged();
    game.play(light.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game)).toEqual([second]);
    game.decide([]);
    answer(game, false);
    resolveAll(game);
    expect(damage(game, first)).toBe(2);
    expect(damage(game, second)).toBe(0);
  });

  it("rejects a play with no unit at a battlefield and can repeat on new targets", () => {
    const noField = makeGame(
      { p1: { hand: [light.id], runes: [rune.id] }, p2: { base: [brutish.id] } },
      defs,
    );
    expect(rejectionOf(() => noField.play(light.id)).code).toBe("no_legal_targets");

    const { game, first, second } = staged();
    game.play(light.id);
    game.decide([second]);
    answer(game, true);
    game.passBoth();
    // Repeating makes new choices (820.2): the second target is chosen again.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game)).toEqual([second]);
    game.decide([second]);
    resolveAll(game);
    expect(damage(game, first)).toBe(4);
    expect(damage(game, second)).toBe(4);
  });
});
