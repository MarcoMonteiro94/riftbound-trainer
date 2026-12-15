import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const hunter = free("Treasure Hunter");
const gust = free("Gust");
const defs = defsOf(hunter, gust);

const goldTokens = (game: Game, seat: "p1" | "p2") =>
  game.state.players[seat].base.filter((id) => {
    const card = game.state.cards[id]!;
    return card.token === true && game.defs[card.defId]?.name === "Gold";
  });

describe("Treasure Hunter: When I move, play a Gold gear token exhausted.", () => {
  it("is registered with the move trigger and the Gold token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Treasure Hunter")).toBe(true);
    expect(CARD_SCRIPTS["Treasure Hunter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", exhausted: true },
    });
  });

  it("plays a Gold gear token exhausted on every move", () => {
    const game = makeGame(
      { p1: { base: [hunter.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", hunter.id);
    const field = game.state.battlefields[0]!;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field.card]!.controller = "p1";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: field.card },
    });
    resolveAll(game);
    const first = goldTokens(game, "p1");
    expect(first).toHaveLength(1);
    expect(game.state.cards[first[0]!]!.exhausted).toBe(true);
    expect(game.defs[game.state.cards[first[0]!]!.defId]!.type).toBe("gear");
    expect(goldTokens(game, "p2")).toHaveLength(0);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(goldTokens(game, "p1")).toHaveLength(2);
  });
});
