import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, settle } from "./helpers";

const solari = free("Solari Shieldbearer");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(solari, sergeant);

describe("Solari Shieldbearer: When you play me, stun a unit.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Solari Shieldbearer")).toBe(true);
    expect(CARD_SCRIPTS["Solari Shieldbearer"]!.abilities).toHaveLength(1);
  });

  it("asks for a unit among every unit on the board and stuns the chosen one", () => {
    const game = makeGame({ p1: { hand: [solari.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(solari.id);
    settle(game);
    const [self] = namedIn(game, "p1", "base", solari.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([self!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.cards[self!]!.stunned).toBeFalsy();
  });

  it("can stun itself when it is the only unit on the board", () => {
    const game = makeGame({ p1: { hand: [solari.id] } }, defs);
    game.play(solari.id);
    settle(game);
    resolveAll(game);
    const [self] = namedIn(game, "p1", "base", solari.id);
    expect(game.state.cards[self!]!.stunned).toBe(true);
  });
});
