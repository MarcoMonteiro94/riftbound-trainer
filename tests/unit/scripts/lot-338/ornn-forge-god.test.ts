import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, mightOf } from "./helpers";

const ornn = free("Ornn - Forge God");
const gear = def("Cull");
const poro = def("Daring Poro");
const defs = defsOf(ornn, gear, poro);

describe("Ornn - Forge God: [Deflect 2], [Weaponmaster], +1 Might for each friendly gear", () => {
  it("is registered with Deflect 2 and Weaponmaster", () => {
    expect(CARD_SCRIPTS["Ornn - Forge God"]!.keywords).toEqual([
      { id: "deflect", value: 2 },
      { id: "weaponmaster" },
    ]);
  });

  it("has +1 Might per friendly gear, ignoring enemy gear", () => {
    const game = makeGame(
      {
        p1: { base: [ornn.id, gear.id, gear.id] },
        p2: { base: [gear.id] },
      },
      defs,
    );
    const [ornnId] = namedIn(game, "p1", "base", ornn.id);
    const keywords = keywordsOf(game.state, game.defs, ornnId!, DEFAULT_RULES.effectProviders);
    expect(keywords).toContainEqual({ id: "deflect", value: 2 });
    expect(keywords).toContainEqual({ id: "weaponmaster" });
    expect(mightOf(game, ornnId!)).toBe(6);

    const noGear = makeGame({ p1: { base: [ornn.id] }, p2: { base: [gear.id] } }, defs);
    const [alone] = namedIn(noGear, "p1", "base", ornn.id);
    expect(mightOf(noGear, alone!)).toBe(4);
  });
});
