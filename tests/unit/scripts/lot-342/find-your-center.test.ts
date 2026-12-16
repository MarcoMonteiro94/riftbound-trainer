import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const center = def("Find Your Center");
const climb = free("Aspirant's Climb");
const calmRune = free("Calm Rune");
const poro = free("Daring Poro");
const defs = defsOf(center, climb, poro, calmRune);

function cast(opponentPoints: number, energy = 3) {
  const game = makeGame(
    {
      p1: { hand: [center.id], mainDeck: [poro.id], runeDeck: [calmRune.id] },
      p2: { mainDeck: Array<string>(4).fill(poro.id) },
    },
    defs,
  );
  game.edit((draft) => {
    draft.players.p2.points = opponentPoints;
  });
  setPool(game, energy);
  return game;
}

describe("Find Your Center: [Action]; costs 2 less near opponent's victory; draw 1 and channel 1 exhausted.", () => {
  it("is registered with Action, the conditional discount and draw + channel", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Find Your Center")).toBe(true);
    expect(CARD_SCRIPTS["Find Your Center"]!.keywords).toEqual([{ id: "action" }]);
    expect(CARD_SCRIPTS["Find Your Center"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
        effects: [{ op: { kind: "modifyCost", discount: { amount: 2 } } }],
      },
    ]);
    expect(CARD_SCRIPTS["Find Your Center"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "draw", amount: 1 },
        { kind: "channel", amount: 1, exhausted: true },
      ],
    });
  });

  it("costs 1 when the opponent is within 3 points of the Victory Score, then draws 1 and channels 1 exhausted rune", () => {
    const game = cast(5, 1);
    game.play(center.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    const runes = namedIn(game, "p1", "base", calmRune.id);
    expect(runes).toHaveLength(1);
    expect(game.state.cards[runes[0]!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "trash", center.id)).toHaveLength(1);
  });

  it("costs 3 when the opponent is 4 points away and cannot be played with 1 Energy", () => {
    const game = cast(4, 1);
    expect(rejectionOf(() => game.play(center.id)).code).toBe("cannot_pay_cost");
  });

  it("reads the Victory Score with Aspirant's Climb in play", () => {
    const game = cast(5, 1);
    becomeField(game, 0, "Aspirant's Climb", "p1");
    expect(rejectionOf(() => game.play(center.id)).code).toBe("cannot_pay_cost");
  });
});
