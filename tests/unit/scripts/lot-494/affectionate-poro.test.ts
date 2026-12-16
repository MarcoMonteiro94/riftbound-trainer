import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, makeGame, namedIn, placeAt, runCombat } from "../lot-344/helpers";

const poro = free("Affectionate Poro");
const weak = dummy("weak", 1);
const harmless = dummy("harmless", 0);
const filler = dummy("filler", 1);
const defs = defsOf(poro, weak, harmless, filler);

describe("Affectionate Poro: when a combat it was in ends, draw 1 if not dealt damage this turn", () => {
  it("is registered with the combat end trigger and the damage condition", () => {
    expect(CARD_SCRIPTS["Affectionate Poro"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "combatEnded",
        filter: { self: true },
        condition: {
          kind: "not",
          condition: { kind: "hasBeenDealtDamageThisTurn" },
        },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("does not draw when it survived combat after being dealt damage, even though the Cleanup healed it", () => {
    const game = makeGame(
      {
        p1: { base: [poro.id], mainDeck: [filler.id] },
        p2: { base: [weak.id] },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0);
    expect(game.state.cards[id!]!.damage).toBe(0);
    expect(game.state.turnCounters.damageReceivedByUnit[id!]).toBe(1);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("draws 1 when the combat ends without it being dealt damage", () => {
    const game = makeGame(
      {
        p1: { base: [poro.id], mainDeck: [filler.id] },
        p2: { base: [harmless.id] },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", harmless.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.turnCounters.damageReceivedByUnit[id!] ?? 0).toBe(0);
  });

  it("draws again in a later turn after damage taken in an earlier turn", () => {
    const game = makeGame(
      {
        p1: { base: [poro.id], mainDeck: [filler.id, filler.id] },
        p2: { base: [weak.id, harmless.id] },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", poro.id);
    const [weakId] = namedIn(game, "p2", "base", weak.id);
    const [harmlessId] = namedIn(game, "p2", "base", harmless.id);
    placeAt(game, 0, "p2", [weakId!]);
    runCombat(game, [id!], 0);
    expect(game.state.players.p1.hand).toHaveLength(0);

    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    const handBefore = game.state.players.p1.hand.length;
    game.edit((draft) => {
      draft.cards[id!]!.exhausted = false;
      const bf = draft.battlefields[0]!;
      bf.units = bf.units.filter((card) => card !== id);
      draft.players.p1.base.push(id!);
      draft.players.p2.base = draft.players.p2.base.filter((card) => card !== harmlessId);
      bf.units.push(harmlessId!);
      bf.controller = "p2";
      draft.cards[bf.card]!.controller = "p2";
    });
    runCombat(game, [id!], 0);
    expect(game.state.players.p1.hand).toHaveLength(handBefore + 1);
  });
});
