import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const shen = free("Shen - Leader of the Kinkou Order");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(shen, sergeant, poro, gust);

function hold(others: number): Game {
  const game = makeGame(
    {
      p1: {
        base: [shen.id, ...Array<string>(others).fill(sergeant.id)],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  const [self] = namedIn(game, "p1", "base", shen.id);
  const allies = namedIn(game, "p1", "base", sergeant.id).slice(0, others);
  placeAt(game, 0, "p1", [self!, ...allies]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
  return game;
}

describe("Shen - Leader of the Kinkou Order: [Shield]. When I hold with exactly one other unit here, score 1 point.", () => {
  it("is registered with Shield and the conditional hold score trigger", () => {
    expect(CARD_SCRIPTS["Shen - Leader of the Kinkou Order"]!.keywords).toEqual([{ id: "shield" }]);
    expect(CARD_SCRIPTS["Shen - Leader of the Kinkou Order"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    });
  });

  it("scores 1 extra point when exactly one other friendly unit is here", () => {
    const game = hold(1);
    expect(game.state.players.p1.points).toBe(2);
  });

  it("scores no extra point alone or with two other friendly units", () => {
    expect(hold(0).state.players.p1.points).toBe(1);
    expect(hold(2).state.players.p1.points).toBe(1);
  });
});
