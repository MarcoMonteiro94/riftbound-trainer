import { describe, expect, it } from "vitest";
import { tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const poro = free("Plundering Poro");
const defs = defsOf(poro);
const goldId = tokenDefinitionId("Gold");

function conquer(game: Game) {
  const [unit] = namedIn(game, "p1", "base", poro.id);
  conquerWith(game, [unit!]);
  settle(game);
  resolveAll(game);
}

describe("Plundering Poro: When I conquer, play a Gold gear token exhausted.", () => {
  it("is registered with the conquer trigger and Gold token effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Plundering Poro")).toBe(true);
    expect(CARD_SCRIPTS["Plundering Poro"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    });
  });

  it("plays an exhausted Gold token to your base when it conquers", () => {
    const game = makeGame({ p1: { base: [poro.id] } }, defs);
    conquer(game);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(1);
    const [gold] = namedIn(game, "p1", "base", goldId);
    expect(game.state.cards[gold!]!.exhausted).toBe(true);
    expect(game.state.players.p2.base).toHaveLength(0);
  });

  it("does not trigger when it only holds a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        p2: { mainDeck: Array<string>(6).fill(poro.id) },
      },
      defs,
    );
    game.edit((draft) => {
      const bf = draft.battlefields[0]!;
      draft.cards[bf.card]!.controller = "p1";
      bf.controller = "p1";
    });
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unit);
      draft.battlefields[0]!.units.push(unit!);
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(0);
  });
});
