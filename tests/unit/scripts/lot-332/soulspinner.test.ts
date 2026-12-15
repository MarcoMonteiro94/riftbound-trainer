import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const card = free("Soulspinner");
const ally = free("Vanguard Sergeant");
const enemy = free("Vanguard Sergeant");
const defs = defsOf(card, ally, enemy);

describe("Soulspinner: [Ambush].", () => {
  it("is registered with Ambush", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Soulspinner")).toBe(true);
    expect(CARD_SCRIPTS["Soulspinner"]!.keywords).toEqual([{ id: "ambush" }]);
  });

  it("enters exhausted when played normally", () => {
    const game = makeGame({ p1: { hand: [card.id] } }, defs);
    game.play(card.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });

  it("can be played as a Reaction to a battlefield where you have units", () => {
    const game = makeGame(
      { p1: { hand: [card.id], base: [ally.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const battlefield = game.state.battlefields[0]!.card;
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    placeAt(game, 0, "p1", [allyId!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    game.play(card.id, { seat: "p1", location: { kind: "battlefield", id: battlefield } });
    resolveAll(game);
    const played = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === card.id,
    );
    expect(played).toHaveLength(1);
  });

  it("rejects an Ambush play to a battlefield where you have no units", () => {
    const game = makeGame({ p1: { hand: [card.id] } }, defs);
    expect(() =>
      game.play(card.id, {
        location: { kind: "battlefield", id: game.state.battlefields[1]!.card },
      }),
    ).toThrow();
  });
});
