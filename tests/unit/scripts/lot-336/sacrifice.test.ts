import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, setPool } from "./helpers";

const sacrifice = def("Sacrifice");
const poro = free("Daring Poro");
const gust = free("Gust");
const rune = def("Fury Rune");

const mighty: CardDefinition = {
  id: "mighty-test",
  name: "Mighty Test",
  type: "unit",
  domains: ["order"],
  energyCost: 0,
  powerCost: [],
  might: 5,
  tags: [],
};

const defs = defsOf(sacrifice, mighty, poro, gust, rune);

describe("Sacrifice: [Reaction]. As an additional cost, kill a friendly Mighty unit. Draw 2 and channel 1 rune exhausted.", () => {
  it("is registered with the mandatory Mighty kill cost and the draw/channel effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sacrifice")).toBe(true);
    expect(CARD_SCRIPTS["Sacrifice"]!.additionalCosts).toMatchObject([
      {
        id: "kill",
        cost: { kill: { filter: { type: "unit", controller: "friendly", mighty: true } } },
      },
    ]);
    expect(CARD_SCRIPTS["Sacrifice"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "draw", amount: 2 },
        { kind: "channel", amount: 1, exhausted: true },
      ],
    });
  });

  it("kills the Mighty unit, draws 2 and channels 1 exhausted rune", () => {
    const game = makeGame(
      {
        p1: {
          hand: [sacrifice.id],
          base: [mighty.id, poro.id],
          mainDeck: [gust.id, gust.id, gust.id],
          runeDeck: [rune.id],
        },
      },
      defs,
    );
    const [mightyId] = namedIn(game, "p1", "base", mighty.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    setPool(game, 1);
    game.play(sacrifice.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", mighty.id)).toHaveLength(1);
    expect(game.state.cards[mightyId!]).toBeUndefined();
    expect(game.state.players.p1.base).toContain(poroId!);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    const [channeled] = namedIn(game, "p1", "base", rune.id);
    expect(channeled).toBeDefined();
    expect(game.state.cards[channeled!]!.exhausted).toBe(true);
  });

  it("is illegal without a friendly Mighty unit", () => {
    const game = makeGame({ p1: { hand: [sacrifice.id], base: [poro.id] } }, defs);
    setPool(game, 1);
    expect(rejectionOf(() => game.play(sacrifice.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(game, "p1", "hand", sacrifice.id)).toHaveLength(1);
  });
});
