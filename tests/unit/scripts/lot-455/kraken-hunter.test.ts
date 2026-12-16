import { describe, expect, it } from "vitest";
import { hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, setPool, type Game } from "./helpers";

const kraken = def("Kraken Hunter");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(kraken, poro, sergeant);

function buffedSetup() {
  const game = makeGame({ p1: { hand: [kraken.id], base: [poro.id, sergeant.id] } }, defs);
  const [a] = namedIn(game, "p1", "base", poro.id);
  const [b] = namedIn(game, "p1", "base", sergeant.id);
  game.edit((draft) => {
    draft.cards[a!]!.counters = { buff: 1 };
    draft.cards[b!]!.counters = { buff: 1 };
  });
  return { game, a: a!, b: b! };
}

const buffsOn = (game: Game, ids: readonly CardInstanceId[]) =>
  ids.map((id) => game.state.cards[id]!.counters?.buff ?? 0);

describe("Kraken Hunter: spend any number of buffs as an additional optional cost, reducing my cost by [body] for each.", () => {
  it("is registered with Accelerate, Assault and the any-number buff cost", () => {
    expect(CARD_SCRIPTS["Kraken Hunter"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "assault" },
    ]);
    expect(CARD_SCRIPTS["Kraken Hunter"]!.additionalCosts).toMatchObject([
      {
        id: "buffs",
        optional: true,
        cost: {
          spendBuff: { count: "anyNumber", filter: { type: "unit", controller: "friendly" } },
        },
        paid: [{ discount: { component: "power", perPaid: 1 } }],
      },
    ]);
  });

  it("spends two buffs to pay two [body] less", () => {
    const { game, a, b } = buffedSetup();
    setPool(game, 3);
    game.play(kraken.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 2 },
    });
    game.decide([a, b]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(buffsOn(game, [a, b])).toEqual([0, 0]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", kraken.id)).toHaveLength(1);
  });

  it("spending one buff pays one [body] less and keeps the other buff", () => {
    const { game, a, b } = buffedSetup();
    setPool(game, 3, { body: 1 });
    game.play(kraken.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([a]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(buffsOn(game, [a, b])).toEqual([0, 1]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", kraken.id)).toHaveLength(1);
  });

  it("declining pays the full cost and keeps the buffs", () => {
    const { game, a, b } = buffedSetup();
    setPool(game, 3, { body: 2 });
    game.play(kraken.id);
    game.decide([a, b]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(false);
    resolveAll(game);
    expect(buffsOn(game, [a, b])).toEqual([1, 1]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", kraken.id)).toHaveLength(1);
  });

  it("does not offer the cost with no buffs on the board", () => {
    const game = makeGame({ p1: { hand: [kraken.id], base: [poro.id] } }, defs);
    setPool(game, 3, { body: 2 });
    game.play(kraken.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p1", "base", kraken.id)).toHaveLength(1);
  });

  it("is deterministic", () => {
    const run = () => {
      const { game, a, b } = buffedSetup();
      setPool(game, 3);
      game.play(kraken.id);
      game.decide([a, b]);
      game.decide(true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
