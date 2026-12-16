import { describe, expect, it } from "vitest";
import { hasKeyword, keywordValue } from "@/lib/sim/engine";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  unitDef,
} from "./helpers";

const ksante = free("K'Sante - Pride of Nazumah");
const shielded = unitDef("ksante-shielded", 3, { keywords: [{ id: "shield", value: 2 }] });
const plain = unitDef("ksante-plain", 3);
const defs = defsOf(ksante, shielded, plain);

function use(target: string) {
  const game = makeGame({ p1: { base: [ksante.id, shielded.id, plain.id] } }, defs);
  const [source] = namedIn(game, "p1", "base", ksante.id);
  const [unit] = namedIn(game, "p1", "base", target);
  setPool(game, 1);
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source!,
    abilityId: "giveAssaultEqualToShield",
  });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [unit!];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
  return { game, unit: unit!, source: source! };
}

describe("K'Sante - Pride of Nazumah: [1],[E]: a friendly unit has Assault equal to its Shield.", () => {
  it("gives a Shield 2 unit Assault 2 and exhausts K'Sante", () => {
    const { game, unit, source } = use(shielded.id);
    expect(hasKeyword(game.state, game.defs, unit, "assault")).toBe(true);
    expect(keywordValue(game.state, game.defs, unit, "assault")).toBe(2);
    expect(game.state.cards[source]!.exhausted).toBe(true);
  });

  it("gives a unit without Shield no Assault", () => {
    const { game, unit } = use(plain.id);
    expect(keywordValue(game.state, game.defs, unit, "assault")).toBe(0);
  });
});
