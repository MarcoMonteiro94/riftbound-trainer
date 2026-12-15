import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const jayce = free("Jayce - Defender of Tomorrow");
const hammer = free("Hand Hammer");
const blade = free("Pendulum Blade");
const defs = defsOf(jayce, hammer, blade);

function activate(game: Game, sourceId: string, abilityId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: sourceId as never,
    abilityId,
  });
}

function staged() {
  const game = makeGame(
    {
      p1: { legend: jayce.id, base: [hammer.id, blade.id] },
    },
    defs,
  );
  const [legend] = namedIn(game, "p1", "legendZone", jayce.id);
  const [gearA, gearB] = [
    ...namedIn(game, "p1", "base", hammer.id),
    ...namedIn(game, "p1", "base", blade.id),
  ];
  return { game, legend: legend!, gearA: gearA!, gearB: gearB! };
}

describe("Jayce - Defender of Tomorrow: Empower [2][rainbow][rainbow]; [1], exhaust: Ready a gear / 2 gear.", () => {
  it("is registered with Empower and the base and Empowered ready abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jayce - Defender of Tomorrow")).toBe(true);
    expect(CARD_SCRIPTS["Jayce - Defender of Tomorrow"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 2, power: ["A", "A"] } },
      { id: "empowered", ability: { id: "empoweredReadyTwoGear", kind: "activated" } },
    ]);
    expect(CARD_SCRIPTS["Jayce - Defender of Tomorrow"]!.abilities[0]).toMatchObject({
      id: "readyGear",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
    });
  });

  it("pays [1] and exhaust to ready a gear, rejecting without Energy or without a gear", () => {
    const { game, legend, gearA } = staged();
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.cards[gearA]!.exhausted = true;
    });
    activate(game, legend, "readyGear");
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([gearA]);
    resolveAll(game);
    expect(game.state.cards[gearA]!.exhausted).toBe(false);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);

    const broke = makeGame({ p1: { legend: jayce.id, base: [hammer.id] } }, defs);
    const [brokeLegend] = namedIn(broke, "p1", "legendZone", jayce.id);
    expect(rejectionOf(() => activate(broke, brokeLegend!, "readyGear")).code).toBe(
      "cannot_pay_cost",
    );

    const empty = makeGame({ p1: { legend: jayce.id } }, defs);
    const [emptyLegend] = namedIn(empty, "p1", "legendZone", jayce.id);
    empty.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(rejectionOf(() => activate(empty, emptyLegend!, "readyGear")).code).toBe(
      "no_legal_targets",
    );
  });

  it("unlocks the Empowered ability only while Empowered and readies up to 2 gear", () => {
    const { game, legend, gearA, gearB } = staged();
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.universal = 2;
    });
    expect(rejectionOf(() => activate(game, legend, "kw:empowered:0")).code).toBe(
      "condition_not_met",
    );

    activate(game, legend, "kw:empower:0");
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.universal).toBe(0);

    game.edit((draft) => {
      draft.cards[gearA]!.exhausted = true;
      draft.cards[gearB]!.exhausted = true;
    });
    activate(game, legend, "kw:empowered:0");
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([gearA, gearB].sort());
    game.decide([gearA, gearB]);
    resolveAll(game);
    expect(game.state.cards[gearA]!.exhausted).toBe(false);
    expect(game.state.cards[gearB]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects Empower without the double rainbow Power", () => {
    const { game, legend } = staged();
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(rejectionOf(() => activate(game, legend, "kw:empower:0")).code).toBe("cannot_pay_cost");
  });
});
