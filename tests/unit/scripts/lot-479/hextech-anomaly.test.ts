import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, setPool } from "./helpers";

const anomaly = free("Hextech Anomaly");
const defs = defsOf(anomaly);

describe("Hextech Anomaly: [Exhaust]: [Reaction] — Pay any amount of [rainbow] to Add that much Energy", () => {
  it("asks for 0 to the usable Power and pays it to Add that much Energy", () => {
    const game = makeGame({ p1: { base: [anomaly.id] } }, defs);
    const [anomalyId] = namedIn(game, "p1", "base", anomaly.id);
    setPool(game, 1, { fury: 1 });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: anomalyId!,
      abilityId: "payAnyPowerForEnergy",
    });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseNumber",
      seat: "p1",
      options: [0, 1, 2],
    });
    game.decide(2);
    expect(game.state.runePools.p1).toMatchObject({
      energy: 3,
      power: { fury: 0 },
      universal: 0,
    });
    expect(game.state.cards[anomalyId!]!.exhausted).toBe(true);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("with no Power in the pool pays 0 and Adds nothing, without asking", () => {
    const game = makeGame({ p1: { base: [anomaly.id] } }, defs);
    const [anomalyId] = namedIn(game, "p1", "base", anomaly.id);
    setPool(game, 2);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: anomalyId!,
      abilityId: "payAnyPowerForEnergy",
    });
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1).toMatchObject({ energy: 2, universal: 0 });
    expect(game.state.cards[anomalyId!]!.exhausted).toBe(true);
  });

  it("is registered with the Reaction keyword and the pay-any-Power cost", () => {
    expect(CARD_SCRIPTS["Hextech Anomaly"]!.abilities).toMatchObject([
      {
        id: "payAnyPowerForEnergy",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { exhaustSelf: true },
        effect: {
          kind: "payToDo",
          cost: { payAny: { of: "power", bind: "paid" } },
          step: { kind: "add", energy: { bound: "paid" } },
        },
      },
    ]);
  });
});
