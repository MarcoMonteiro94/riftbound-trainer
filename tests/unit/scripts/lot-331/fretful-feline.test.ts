import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const feline = free("Fretful Feline");
const readySpell = free("On the Hunt");
const defs = defsOf(feline, readySpell);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Fretful Feline: When I become ready, give me +2 Might this turn.", () => {
  it("is registered with the ready trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fretful Feline")).toBe(true);
    expect(CARD_SCRIPTS["Fretful Feline"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "readied", filter: { self: true } },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    });
  });

  it("gives +2 Might this turn when it becomes ready", () => {
    const game = makeGame({ p1: { base: [feline.id], hand: [readySpell.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", feline.id);
    game.edit((draft) => void (draft.cards[unit!]!.exhausted = true));
    expect(mightOf(game, unit!)).toBe(5);
    game.play(readySpell.id);
    resolveAll(game);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(mightOf(game, unit!)).toBe(7);
  });

  it("does not trigger when it is already ready", () => {
    const game = makeGame({ p1: { base: [feline.id], hand: [readySpell.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", feline.id);
    game.play(readySpell.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(5);
  });
});
