import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const leader = free("Reluctant Leader");
const poro = free("Daring Poro");
const rally = free("Rally the Troops");
const defs = defsOf(leader, poro, rally);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Reluctant Leader: When you play another unit, give me +2 Might this turn.", () => {
  it("is registered with the friendly another-unit play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Reluctant Leader")).toBe(true);
    expect(CARD_SCRIPTS["Reluctant Leader"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "unit", controller: "friendly", self: false },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    });
  });

  it("gives itself +2 Might this turn when you play another unit", () => {
    const game = makeGame(
      { p1: { base: [leader.id], hand: [poro.id, rally.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [leaderId] = namedIn(game, "p1", "base", leader.id);
    expect(mightOf(game, leaderId!)).toBe(3);
    game.play(poro.id);
    resolveAll(game);
    expect(mightOf(game, leaderId!)).toBe(5);

    game.play(rally.id);
    resolveAll(game);
    expect(mightOf(game, leaderId!)).toBe(5);
  });

  it("does not trigger for its own play or an enemy unit", () => {
    const self = makeGame({ p1: { hand: [leader.id] } }, defs);
    self.play(leader.id);
    resolveAll(self);
    const [selfId] = namedIn(self, "p1", "base", leader.id);
    expect(mightOf(self, selfId!)).toBe(3);

    const enemy = makeGame({ p1: { base: [leader.id] }, p2: { hand: [poro.id] } }, defs);
    const [leaderId] = namedIn(enemy, "p1", "base", leader.id);
    enemy.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    enemy.play(poro.id, { seat: "p2" });
    resolveAll(enemy);
    expect(mightOf(enemy, leaderId!)).toBe(3);
  });
});
