import { describe, expect, it } from "vitest";
import { assertConservation, tokenDefinitionId, type CardDefinition } from "@/lib/sim/engine";
import { becomeField, defsOf, driveWith, free, makeGame, namedIn, placeAt } from "./helpers";
import { unitDef } from "../lot-351/helpers";

const ivern = free("Ivern - Green Father");
const grove = free("Grove of the God-Willow");
const poro = unitDef("lot589-poro", 2);
const filler = unitDef("lot589-filler", 1);
const plain: CardDefinition = {
  id: "lot589-plain-legend",
  name: "lot589-plain-legend",
  type: "legend",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const defs = defsOf(ivern, grove, poro, filler, plain);

function drive(game: ReturnType<typeof makeGame>, yes: boolean) {
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return yes;
    if (decision.kind === "chooseObjects") return (decision.options as string[]).slice(0, 1);
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "chooseLocation") return (decision.options as string[])[0]!;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

function round(game: ReturnType<typeof makeGame>, yes: boolean) {
  game.apply({ type: "endTurn", seat: "p1" });
  drive(game, yes);
  game.apply({ type: "endTurn", seat: "p2" });
  drive(game, yes);
}

function stage() {
  const game = makeGame(
    {
      p1: { legend: ivern.id, base: [poro.id], mainDeck: Array<string>(12).fill(filler.id) },
      p2: { mainDeck: Array<string>(12).fill(filler.id) },
    },
    defs,
  );
  becomeField(game, 0, "Grove of the God-Willow", "p1");
  const [poroId] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [poroId!]);
  return { game, poroId: poroId! };
}

describe("Brush: when you score here, you may replace it with the battlefield it replaced", () => {
  it("swaps the original battlefield back, keeping units and control", () => {
    const { game, poroId } = stage();
    const original = game.state.battlefields[0]!.card;
    round(game, true);
    // Ivern has done his part: swap him for a plain Legend so only Brush acts next.
    const [legendId] = namedIn(game, "p1", "legendZone", ivern.id);
    game.edit((draft) => {
      draft.cards[legendId!]!.defId = plain.id;
    });
    // Brush stands in for the original; scoring there again restores it.
    expect(game.state.battlefields[0]!.card).not.toBe(game.state.battlefields[0]!.replacedCard);
    round(game, true);
    const bf = game.state.battlefields[0]!;
    expect(bf.card).toBe(original);
    expect(bf.replacedCard).toBeUndefined();
    expect(bf.controller).toBe("p1");
    expect(bf.units).toContain(poroId);
    expect(
      Object.values(game.state.cards).some((card) => card.defId === tokenDefinitionId("Brush")),
    ).toBe(false);
    assertConservation(game.state);
  });

  it("declining keeps Brush in place", () => {
    const { game } = stage();
    const original = game.state.battlefields[0]!.card;
    round(game, true);
    const [legendId] = namedIn(game, "p1", "legendZone", ivern.id);
    game.edit((draft) => {
      draft.cards[legendId!]!.defId = plain.id;
    });
    const brush = game.state.battlefields[0]!.card;
    round(game, false);
    const bf = game.state.battlefields[0]!;
    expect(bf.card).toBe(brush);
    expect(bf.card).not.toBe(original);
    expect(bf.replacedCard).toBe(original);
    assertConservation(game.state);
  });
});
