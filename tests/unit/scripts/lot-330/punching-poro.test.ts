import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const poro = free("Punching Poro");
const gust = free("Gust");
const defs = defsOf(poro, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function empower(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id,
    abilityId: "kw:empower:0",
  });
}

describe("Punching Poro: [Empower] — Discard 1. [Empowered][>] I have +1 :rb_might:.", () => {
  it("is registered with the Discard 1 Empower cost and the Empowered +1 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Punching Poro")).toBe(true);
    expect(CARD_SCRIPTS["Punching Poro"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { discard: { count: 1 } },
    });
    expect(CARD_SCRIPTS["Punching Poro"]!.keywords?.[1]).toMatchObject({
      id: "empowered",
      ability: {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "modifyMight", amount: 1 } }],
      },
    });
  });

  it("discards 1 to become Empowered and gains +1 Might", () => {
    const game = makeGame({ p1: { base: [poro.id], hand: [gust.id, gust.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    const hand = namedIn(game, "p1", "hand", gust.id);
    expect(mightOf(game, unit!)).toBe(2);
    empower(game, unit!);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([...hand].sort());
    game.decide([hand[1]!]);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.cards[unit!]!.counters).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toEqual([hand[0]]);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("rejects the Empower ability without a card in hand", () => {
    const game = makeGame({ p1: { base: [poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("cannot_pay_cost");
    expect(game.state.cards[unit!]!.empowered ?? false).toBe(false);
  });
});
