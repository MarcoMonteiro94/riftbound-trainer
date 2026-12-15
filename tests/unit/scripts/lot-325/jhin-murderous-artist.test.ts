import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const jhin = free("Jhin - Murderous Artist");
const other = free("Vanguard Sergeant");
const defs = defsOf(jhin, other);

describe("Jhin - Murderous Artist: [Deflect]. [Ganking]. When I move, [Add] :rb_energy_1::rb_rune_rainbow:.", () => {
  it("is registered with Deflect, Ganking and the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jhin - Murderous Artist")).toBe(true);
    expect(CARD_SCRIPTS["Jhin - Murderous Artist"]!.keywords).toEqual([
      { id: "deflect" },
      { id: "ganking" },
    ]);
    expect(CARD_SCRIPTS["Jhin - Murderous Artist"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "add", energy: 1, universal: 1 },
    });
  });

  it("adds 1 Energy and 1 universal Power when it moves", () => {
    const game = makeGame({ p1: { base: [jhin.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", jhin.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.universal).toBe(1);
    expect(game.defs[jhin.id]!.keywords).toEqual(
      expect.arrayContaining([{ id: "deflect" }, { id: "ganking" }]),
    );
  });

  it("does not trigger when another unit moves", () => {
    const game = makeGame({ p1: { base: [jhin.id, other.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", other.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(def("Jhin - Murderous Artist").id).toBe(jhin.id);
  });

  it("can move from battlefield to battlefield with Ganking", () => {
    const game = makeGame({ p1: { base: [jhin.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", jhin.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[1]!.card },
    });
    resolveAll(game);
    expect(game.state.battlefields[1]!.units).toContain(unit);
    expect(game.state.runePools.p1.energy).toBe(1);
  });
});
