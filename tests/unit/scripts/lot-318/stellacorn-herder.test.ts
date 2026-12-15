import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const card = free("Stellacorn Herder");
const other = free("Vanguard Sergeant");
const deckCard = free("Gust");
const defs = defsOf(card, other, deckCard);

describe("Stellacorn Herder: When I move, draw 1.", () => {
  it("is registered with the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stellacorn Herder")).toBe(true);
    expect(CARD_SCRIPTS["Stellacorn Herder"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when it moves to a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [card.id], mainDeck: [deckCard.id, deckCard.id] },
        p2: { mainDeck: [deckCard.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", card.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", deckCard.id)).toHaveLength(1);
  });

  it("does not draw when another friendly unit moves", () => {
    const game = makeGame(
      {
        p1: { base: [card.id, other.id], mainDeck: [deckCard.id] },
        p2: { mainDeck: [deckCard.id] },
      },
      defs,
    );
    const [mover] = namedIn(game, "p1", "base", other.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [mover!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", deckCard.id)).toHaveLength(0);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [card.id], mainDeck: [deckCard.id, deckCard.id] },
          p2: { mainDeck: [deckCard.id] },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", card.id);
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [unit!],
        destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
      });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
