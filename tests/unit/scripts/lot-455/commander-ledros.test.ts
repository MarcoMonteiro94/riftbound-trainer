import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, setPool } from "./helpers";

const ledros = def("Commander Ledros");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(ledros, poro, sergeant);

function stage(units: number, energy: number, order: number) {
  const base = Array.from({ length: units }, () => poro.id);
  const game = makeGame({ p1: { hand: [ledros.id], base } }, defs);
  const victims = namedIn(game, "p1", "base", poro.id);
  setPool(game, energy, { order });
  return { game, victims };
}

describe("Commander Ledros: kill any number of friendly units as an additional optional cost, reducing my cost by [order] for each.", () => {
  it("is registered with Deflect, Ganking and the any-number kill cost", () => {
    expect(CARD_SCRIPTS["Commander Ledros"]!.keywords).toEqual([
      { id: "deflect" },
      { id: "ganking" },
    ]);
    expect(CARD_SCRIPTS["Commander Ledros"]!.additionalCosts).toMatchObject([
      {
        id: "kill",
        optional: true,
        cost: { kill: { count: "anyNumber", filter: { type: "unit", controller: "friendly" } } },
        paid: [{ discount: { component: "power", perPaid: 1 } }],
      },
    ]);
  });

  it("kills two friendly units to pay two [order] less", () => {
    const { game, victims } = stage(2, 6, 2);
    game.play(ledros.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 2 },
    });
    game.decide(victims);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", ledros.id)).toHaveLength(1);
  });

  it("declining pays the full cost and keeps the units", () => {
    const { game, victims } = stage(2, 6, 4);
    game.play(ledros.id);
    game.decide(victims);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(false);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", ledros.id)).toHaveLength(1);
  });

  it("does not offer the cost with no friendly units and pays the printed cost", () => {
    const { game } = stage(0, 6, 4);
    game.play(ledros.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", ledros.id)).toHaveLength(1);
  });

  it("is deterministic", () => {
    const run = () => {
      const { game, victims } = stage(1, 6, 3);
      game.play(ledros.id);
      game.decide(victims);
      game.decide(true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
