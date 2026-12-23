import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./lot-323/helpers";

const disintegrate = free("Disintegrate");
const poro = free("Daring Poro");
const angel = free("Guardian Angel");
const filler = free("Demacian Diplomat");
const defs = defsOf(disintegrate, poro, angel, filler);

describe("Disintegrate: Deal 3 to a unit at a battlefield. If this kills it, do this: draw 1. (errata oficial)", () => {
  it("a lethal kill draws 1 in a separate Reflexive Trigger item on the Chain (388.2)", () => {
    const game = makeGame(
      {
        p1: { hand: [disintegrate.id], mainDeck: [filler.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [unit!]);
    game.play(disintegrate.id);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    // The spell resolved and killed it; the draw waits in its own ability item.
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]).toMatchObject({ kind: "ability", origin: "triggered" });
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(0);
    game.passBoth();
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("does not draw when Guardian Angel replaces the lethal death (370.1.a.1, 429.5.c)", () => {
    const game = makeGame(
      {
        p1: { hand: [disintegrate.id], base: [poro.id, angel.id], mainDeck: [filler.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [unit!]);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    const before = game.state.players.p1.hand.length;
    game.play(disintegrate.id);
    resolveAll(game);
    expect(game.state.cards[unit!]).toBeDefined();
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);
    expect(game.state.players.p1.hand.length).toBe(before - 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(0);
  });
});
