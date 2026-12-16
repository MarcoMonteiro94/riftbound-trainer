import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, playOut, resolveAll, setPool, settle } from "./helpers";

const fiora = free("Fiora - Worthy");
const grower = (start: number): CardDefinition => ({
  id: `grower-${start}`,
  name: `Grower ${start}`,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: start,
  tags: [],
  abilities: [
    {
      id: "grow",
      kind: "activated",
      cost: { energy: 1 },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
});
const grow3 = grower(3);
const grow2 = grower(2);
const defs = defsOf(fiora, grow3, grow2);

function stage(start: number, power: boolean, exhausted = true) {
  const grow = start === 3 ? grow3 : grow2;
  const game = makeGame({ p1: { base: [fiora.id, grow.id] } }, defs);
  const [unit] = namedIn(game, "p1", "base", grow.id);
  setPool(game, 1, power ? { order: 1 } : {});
  game.edit((draft) => {
    if (exhausted) draft.cards[unit!]!.exhausted = true;
  });
  return { game, unit: unit! };
}

function activateGrow(game: ReturnType<typeof makeGame>, unit: string) {
  game.apply({ type: "activateAbility", seat: "p1", sourceId: unit, abilityId: "grow" });
}

describe("Fiora - Worthy: When a unit you control becomes [Mighty], you may pay order to ready it.", () => {
  it("is registered with the optional order cost and ready-it effect", () => {
    expect(CARD_SCRIPTS["Fiora - Worthy"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "becameMighty", filter: { type: "unit", controller: "friendly" } },
      optional: true,
      cost: { power: ["order"] },
      effect: { kind: "ready", target: { bound: "it" } },
    });
  });

  it("pays order to ready the friendly unit that became Mighty", () => {
    const { game, unit } = stage(3, true);
    activateGrow(game, unit);
    playOut(game, { yesNo: () => true });
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("declines the optional trigger and leaves the unit exhausted", () => {
    const { game, unit } = stage(3, true);
    activateGrow(game, unit);
    playOut(game, { yesNo: () => false });
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(1);
  });

  it("does not offer paying order when the controller has none", () => {
    const { game, unit } = stage(3, false);
    activateGrow(game, unit);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
    playOut(game);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
  });

  it("does not trigger for an opponent's unit becoming Mighty", () => {
    const game = makeGame({ p1: { base: [grow3.id] }, p2: { base: [fiora.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", grow3.id);
    setPool(game, 1, { order: 1 });
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    activateGrow(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(1);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does not trigger when the unit stays below Mighty", () => {
    const { game, unit } = stage(2, true);
    activateGrow(game, unit);
    resolveAll(game);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(1);
    expect(game.state.pendingDecision).toBeNull();
  });
});
