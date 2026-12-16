import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";

const jarvan = free("Jarvan IV - Exemplar of Demacia");
const holder = unitDef("jarvan-holder", 2);
const mover = unitDef("jarvan-mover", 2);
const deployGear: CardDefinition = {
  id: "jarvan-deploy-gear",
  name: "Deploy Gear",
  type: "gear",
  domains: ["order"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "deploy" }],
};
const plainGear: CardDefinition = { ...deployGear, id: "jarvan-plain-gear", keywords: [] };
const defs = defsOf(jarvan, holder, mover, deployGear, plainGear);

function stage(gear: CardDefinition) {
  const game = makeGame(
    { p1: { legend: jarvan.id, hand: [gear.id], base: [holder.id, mover.id] } },
    defs,
  );
  placeAt(game, 0, "p1", namedIn(game, "p1", "base", holder.id));
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  const [unit] = namedIn(game, "p1", "base", mover.id);
  const [legend] = namedIn(game, "p1", "legendZone", jarvan.id);
  // Only a gear with [Deploy] may be played to a battlefield.
  game.play(gear.id, {
    location:
      gear === deployGear
        ? { kind: "battlefield", id: game.state.battlefields[0]!.card }
        : { kind: "base" },
  });
  return { game, unit: unit!, legend: legend! };
}

function answerWith(game: ReturnType<typeof stage>["game"], unit: string, accept: boolean) {
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") return [unit];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Jarvan IV - Exemplar of Demacia: when you play a gear with [Deploy], you may exhaust me and pay [A] to move a friendly unit there.", () => {
  it("moves a friendly unit to the gear's battlefield, exhausting the legend", () => {
    const { game, unit, legend } = stage(deployGear);
    answerWith(game, unit, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(unit);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("does nothing when declined", () => {
    const { game, unit, legend } = stage(deployGear);
    answerWith(game, unit, false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
    expect(game.state.cards[legend]!.exhausted).toBeFalsy();
    expect(game.state.runePools.p1.universal).toBe(1);
  });

  it("does not trigger for a gear without Deploy", () => {
    const { game, unit } = stage(plainGear);
    answerWith(game, unit, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
  });
});
