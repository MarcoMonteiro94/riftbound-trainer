import { describe, expect, it } from "vitest";
import { moveCard, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setExhausted,
  type Game,
} from "./helpers";

const lucian = free("Lucian - Merciless");
const poro = free("Daring Poro");
const defs = defsOf(lucian, poro);

function stage() {
  const game = makeGame({ p1: { base: [lucian.id] }, p2: { base: [poro.id] } }, defs);
  game.edit((draft) => {
    draft.victoryScore = 1_000_000;
  });
  const [id] = namedIn(game, "p1", "base", lucian.id);
  return { game, id: id! };
}

function conquer(game: Game, id: CardInstanceId, index: number) {
  conquerWith(game, [id], index);
  resolveAll(game);
}

describe("Lucian - Merciless: [Weaponmaster]. The first time I conquer each turn, ready me.", () => {
  it("is registered with Weaponmaster and the first-Conquer ready trigger", () => {
    expect(CARD_SCRIPTS["Lucian - Merciless"]!.keywords).toEqual([{ id: "weaponmaster" }]);
    expect(CARD_SCRIPTS["Lucian - Merciless"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "ready", target: "self" },
    });
  });

  it("readies on the first Conquer of the turn", () => {
    const { game, id } = stage();
    conquer(game, id, 0);
    expect(game.state.battlefields[0]!.controller).toBe("p1");
    expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("does not ready again on a second Conquer in the same turn", () => {
    const { game, id } = stage();
    conquer(game, id, 0);
    expect(game.state.cards[id]!.exhausted).toBe(false);

    // Stage a second Conquer with a real Standard Move from the Base.
    game.edit((draft) => {
      moveCard(draft, id, { zone: "base", seat: "p1" });
    });
    setExhausted(game, id, false);
    conquer(game, id, 1);
    expect(game.state.battlefields[1]!.controller).toBe("p1");
    expect(game.state.cards[id]!.exhausted).toBe(true);
  });
});
