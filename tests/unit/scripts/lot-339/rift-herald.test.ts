import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, def, defsOf, free, makeGame, namedIn, optionsOf, settle } from "./helpers";

const herald = def("Rift Herald");
const gust = def("Gust");
const poro = free("Daring Poro");
const defs = defsOf(herald, gust, poro);

describe("Rift Herald: on move look at top 3, may reveal and draw a unit, recycle the rest; Deathknell plays a hand unit ignoring Energy.", () => {
  it("is registered with the move look/choose/recycle trigger and the Deathknell keyword", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rift Herald")).toBe(true);
    expect(CARD_SCRIPTS["Rift Herald"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
    });
    expect(CARD_SCRIPTS["Rift Herald"]!.keywords).toMatchObject([
      { id: "deathknell", ability: { kind: "triggered", trigger: { event: "unitKilled" } } },
    ]);
  });

  it("may decline to reveal a looked unit, recycling all looked cards", () => {
    const game = makeGame(
      {
        p1: {
          base: [herald.id],
          mainDeck: [poro.id, gust.id, gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    const [heraldId] = namedIn(game, "p1", "base", herald.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [heraldId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game).map((id) => game.state.cards[id]!.defId)).toEqual([poro.id]);
    answer(game, []);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems" });
    answer(game, [...(game.state.pendingDecision!.options as string[])]);
    settle(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "mainDeck", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(2);
  });
});
