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

const shen = free("Shen - Scourge of Shadows");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(shen, sergeant, gust);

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

describe("Shen - Scourge of Shadows: When I hold with exactly one other unit here, draw 1.", () => {
  it("is registered with the conditional hold draw trigger", () => {
    expect(CARD_SCRIPTS["Shen - Scourge of Shadows"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when exactly one other friendly unit is here", () => {
    const game = hold(1);
    // Draw Phase 1 + the hold trigger 1.
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("draws no extra card alone or with two other friendly units", () => {
    expect(namedIn(hold(0), "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(hold(2), "p1", "hand", gust.id)).toHaveLength(1);
  });
});
