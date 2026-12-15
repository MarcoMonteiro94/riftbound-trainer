import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, type Game } from "./helpers";

const jammer = free("Gem Jammer");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(jammer, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const hasKeyword = (game: Game, id: string, keyword: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).some((k) => k.id === keyword);

describe("Gem Jammer: When you play me, give a unit [Ganking] this turn.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gem Jammer")).toBe(true);
    expect(CARD_SCRIPTS["Gem Jammer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("gives Ganking to a chosen friendly or enemy unit until end of turn", () => {
    const game = makeGame({ p1: { hand: [jammer.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(jammer.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const [self] = namedIn(game, "p1", "base", jammer.id);
    expect([...optionsOf(game)].sort()).toEqual([self!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(hasKeyword(game, enemy!, "ganking")).toBe(true);
    expect(hasKeyword(game, self!, "ganking")).toBe(false);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(hasKeyword(game, enemy!, "ganking")).toBe(false);
  });

  it("does not trigger when another unit is played", () => {
    const game = makeGame({ p1: { hand: [sergeant.id], base: [jammer.id] } }, defs);
    game.play(sergeant.id);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });
});
