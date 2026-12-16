import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import {
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  unitDef,
} from "./helpers";

const nazuman = free("Nazuman Ntofo");
const wearer = unitDef("nazuman-wearer", 2);
const defs = defsOf(nazuman, wearer);

describe("Nazuman Ntofo: [Equip] [1]. [Shield 2] (while attached).", () => {
  it("attaches to a friendly unit with Equip and gives it Shield", () => {
    const game = makeGame({ p1: { base: [nazuman.id, wearer.id] } }, defs);
    setPool(game, 1);
    const [gear] = namedIn(game, "p1", "base", nazuman.id);
    const [unit] = namedIn(game, "p1", "base", wearer.id);
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "kw:equip:0" });
    driveAuto(game);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(hasKeyword(game.state, game.defs, unit!, "shield", DEFAULT_RULES.effectProviders)).toBe(
      true,
    );
  });
});
