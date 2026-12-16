import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, hideCard, makeGame, namedIn, placeAt, playOut } from "./helpers";

const evelynn = free("Evelynn - Entrancing");
const enemy = dummy("enemy", 2);
const defs = defsOf(evelynn, enemy);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [evelynn.id] },
      p2: { base: [enemy.id, enemy.id, enemy.id] },
    },
    defs,
  );
  const [atBase, atOther, here] = namedIn(game, "p2", "base", enemy.id);
  placeAt(game, 1, "p2", [atOther!]);
  placeAt(game, 0, "p2", [here!]);
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    draft.cards[draft.battlefields[0]!.card]!.controller = "p1";
  });
  const handCard = game.state.players.p1.hand[0]!;
  const facedown = hideCard(game, "p1", handCard);
  const field = game.state.battlefields[0]!.card;
  return { game, field, facedown, atBase: atBase!, atOther: atOther!, here: here! };
}

describe("Evelynn - Entrancing: [Hidden]. [Backline]. When played from face down on your turn, may move an enemy unit at a different location to my battlefield.", () => {
  it("is registered with Hidden, Backline and the move-enemy trigger", () => {
    expect(CARD_SCRIPTS["Evelynn - Entrancing"]!.keywords).toEqual([
      { id: "hidden" },
      { id: "backline" },
    ]);
    expect(CARD_SCRIPTS["Evelynn - Entrancing"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            { kind: "playOrigin", origin: "facedown" },
            { kind: "turn", whose: "yours" },
          ],
        },
      },
    });
  });

  it("may move an enemy unit from another location to her battlefield", () => {
    const { game, field, facedown, atBase, atOther, here } = stage();
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    playOut(game, {
      yesNo: () => true,
      pick: (options) => {
        expect(options).toContain(atBase);
        expect(options).toContain(atOther);
        expect(options).not.toContain(here);
        return [atBase];
      },
    });
    expect(game.state.battlefields[0]!.units).toContain(atBase);
    expect(game.state.battlefields[0]!.units).toContain(here);
    expect(game.state.players.p2.base).not.toContain(here);
    expect(game.state.battlefields[1]!.units).toContain(atOther);
  });

  it("declining leaves the enemy unit where it was", () => {
    const { game, field, facedown, atBase } = stage();
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    playOut(game, { yesNo: () => false });
    expect(game.state.battlefields[0]!.units).not.toContain(atBase);
    expect(game.state.players.p2.base).toContain(atBase);
  });
});
