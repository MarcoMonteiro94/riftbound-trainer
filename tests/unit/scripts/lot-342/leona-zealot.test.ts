import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, mightOf, namedIn, placeAt, resolveAll } from "./helpers";

const leona = free("Leona - Zealot");

const big: CardDefinition = {
  id: "big-unit",
  name: "Big Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const mid: CardDefinition = {
  id: "mid-unit",
  name: "Mid Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 6,
  tags: [],
};
const defs = defsOf(leona, big, mid);

function playLeona(opponentPoints: number) {
  const game = makeGame({ p1: { hand: [leona.id] } }, defs);
  game.edit((draft) => {
    draft.players.p2.points = opponentPoints;
  });
  game.play(leona.id);
  resolveAll(game);
  return game;
}

describe("Leona - Zealot: enters ready near opponent's victory; stunned enemy units here have -8 Might, min 1.", () => {
  it("is registered with the enter-ready replacement and the stunned-enemy passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Leona - Zealot")).toBe(true);
    expect(CARD_SCRIPTS["Leona - Zealot"]!.abilities).toMatchObject([
      {
        kind: "replacement",
        event: "enterBoard",
        condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
      {
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "enemy", location: "here", stunned: true },
            op: { kind: "modifyMight", amount: -8, min: 1 },
          },
        ],
      },
    ]);
  });

  it("enters ready when the opponent's score is within 3 points of the Victory Score, else exhausted", () => {
    const near = playLeona(5);
    const [nearId] = namedIn(near, "p1", "base", leona.id);
    expect(near.state.cards[nearId!]!.exhausted).toBe(false);

    const far = playLeona(4);
    const [farId] = namedIn(far, "p1", "base", leona.id);
    expect(far.state.cards[farId!]!.exhausted).toBe(true);
  });

  it("gives stunned enemy units here -8 Might to a minimum of 1, and ignores others", () => {
    const game = makeGame(
      {
        p1: { base: [leona.id] },
        p2: { base: [big.id, big.id, mid.id, big.id] },
      },
      defs,
    );
    const [leonaId] = namedIn(game, "p1", "base", leona.id);
    const [midHere] = namedIn(game, "p2", "base", mid.id);
    const [bigStunnedHere, bigUnstunnedHere, bigAtBase] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p1", [leonaId!, midHere!, bigStunnedHere!, bigUnstunnedHere!]);
    game.edit((draft) => {
      draft.cards[midHere!]!.stunned = true;
      draft.cards[bigStunnedHere!]!.stunned = true;
      draft.cards[bigAtBase!]!.stunned = true;
    });
    expect(field(game, 0).units).toEqual(
      expect.arrayContaining([leonaId, midHere, bigStunnedHere, bigUnstunnedHere]),
    );
    expect(mightOf(game, midHere!)).toBe(1);
    expect(mightOf(game, bigStunnedHere!)).toBe(2);
    expect(mightOf(game, bigUnstunnedHere!)).toBe(10);
    expect(mightOf(game, bigAtBase!)).toBe(10);
  });
});
