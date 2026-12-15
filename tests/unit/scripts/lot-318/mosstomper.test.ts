import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const card = free("Mosstomper");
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

describe("Mosstomper: [Hunt 2]. [Level 3][>] I have +1 [Might] and [Deflect].", () => {
  it("is registered with Hunt 2 and Level 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mosstomper")).toBe(true);
    expect(CARD_SCRIPTS["Mosstomper"]!.keywords).toMatchObject([
      { id: "hunt", value: 2 },
      { id: "level", value: 3 },
    ]);
  });

  it("gains +1 Might and Deflect at 3+ XP, not before", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);
    expect(
      keywordsOf(game.state, game.defs, unit!, providers).some((k) => k.id === "deflect"),
    ).toBe(false);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(4);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({
      id: "deflect",
      value: 1,
    });
  });

  it("Hunt 2 gives 2 XP when it conquers and turns on Level 3 with 1 XP already held", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { mainDeck: [filler.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    conquer(game, unit!);
    expect(game.state.players.p1.xp).toBe(3);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(4);
  });

  it("does not level up below 3 XP", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { mainDeck: [filler.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    conquer(game, unit!);
    expect(game.state.players.p1.xp).toBe(2);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [card.id] }, p2: { mainDeck: [filler.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", card.id);
      game.edit((draft) => {
        draft.players.p1.xp = 1;
      });
      conquer(game, unit!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
