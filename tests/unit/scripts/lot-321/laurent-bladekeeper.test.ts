import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const laurent = free("Laurent Bladekeeper");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(laurent, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Laurent Bladekeeper: Ganking.", () => {
  it("is registered with Ganking", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Laurent Bladekeeper")).toBe(true);
    expect(CARD_SCRIPTS["Laurent Bladekeeper"]!.keywords).toEqual([{ id: "ganking" }]);
  });

  it("has Ganking and can Standard Move from one battlefield to another", () => {
    const game = makeGame({ p1: { base: [laurent.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", laurent.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "ganking" }]);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[1]!.card },
    });
    expect(game.state.battlefields[1]!.units).toContain(unit);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
  });
});
