import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hashState, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const card = free("Voracious Gromp");
const filler = free("Vanguard Sergeant");
const defs = defsOf(card, filler);
const providers = DEFAULT_RULES.effectProviders;

function conquer(game: Game, unitId: string) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unitId],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  resolveAll(game);
}

describe("Voracious Gromp: [Hunt 3].", () => {
  it("is registered with Hunt 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Voracious Gromp")).toBe(true);
    expect(CARD_SCRIPTS["Voracious Gromp"]!.keywords).toEqual([{ id: "hunt", value: 3 }]);
  });

  it("carries Hunt 3 on the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "hunt", value: 3 }]);
  });

  it("gains 3 XP when it conquers a battlefield", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { mainDeck: [filler.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    conquer(game, unit!);
    expect(game.state.players.p1.xp).toBe(3);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [card.id] }, p2: { mainDeck: [filler.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", card.id);
      conquer(game, unit!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
