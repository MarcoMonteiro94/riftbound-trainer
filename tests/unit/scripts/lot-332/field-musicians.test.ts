import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, type Game } from "./helpers";

const musicians = free("Field Musicians");
const poro = free("Daring Poro");
const hammer = free("Hand Hammer");
const defs = defsOf(musicians, poro, hammer);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Field Musicians: When you play me, give a unit +3 Might this turn.", () => {
  it("is registered with the play trigger, a unit target and +3 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Field Musicians")).toBe(true);
    expect(CARD_SCRIPTS["Field Musicians"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
        ],
      },
    });
  });

  it("gives a chosen unit +3 Might and only offers units", () => {
    const game = makeGame(
      {
        p1: { hand: [musicians.id], base: [hammer.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", hammer.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.play(musicians.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect(options).not.toContain(gear);
    expect(options).toContain(enemy);
    const [self] = namedIn(game, "p1", "base", musicians.id);
    expect(options).toContain(self);
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(5);
    expect(mightOf(game, self!)).toBe(3);
  });
});
