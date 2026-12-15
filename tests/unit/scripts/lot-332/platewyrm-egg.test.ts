import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const egg = free("Platewyrm Egg");
const gate = free("Acceleration Gate");
const defs = defsOf(egg, gate);

function activate(game: Game, id: string, abilityId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId,
  });
}

function readyEgg(game: Game, gearId: string) {
  const gateCard = game.state.players.p1.hand.find((id) => game.state.cards[id]!.defId === gate.id);
  if (gateCard === undefined) throw new Error("No Acceleration Gate in hand");
  game.play(gate.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([gearId]);
  resolveAll(game);
}

function staged() {
  const game = makeGame({ p1: { base: [egg.id], hand: [gate.id] } }, defs);
  const [gear] = namedIn(game, "p1", "base", egg.id);
  return { game, gear: gear! };
}

describe("Platewyrm Egg: enters exhausted; Empower [1][exhaust]; Reaction exhaust: Add 1, or 2 if Empowered.", () => {
  it("is registered with the enter-exhausted replacement, the Empower cost and both Reaction Add abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Platewyrm Egg")).toBe(true);
    expect(CARD_SCRIPTS["Platewyrm Egg"]!.abilities).toMatchObject([
      {
        id: "enterExhausted",
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: true }],
      },
      {
        id: "addOneEnergy",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1 },
      },
      {
        id: "addTwoEnergyEmpowered",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        condition: { kind: "sourceEmpowered" },
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 2 },
      },
    ]);
    expect(CARD_SCRIPTS["Platewyrm Egg"]!.keywords).toEqual([
      { id: "empower", value: { energy: 1, exhaustSelf: true } },
    ]);
  });

  it("enters exhausted when played", () => {
    const game = makeGame({ p1: { hand: [egg.id] } }, defs);
    game.play(egg.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", egg.id);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("exhausts on a Reaction to Add 1 Energy while not Empowered", () => {
    const game = makeGame({ p1: { base: [egg.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", egg.id);
    opponentsTurn(game);
    activate(game, gear!, "addOneEnergy");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    game.edit((draft) => {
      draft.chain.priority = "p1";
      draft.cards[gear!]!.exhausted = false;
    });
    expect(rejectionOf(() => activate(game, gear!, "addTwoEnergyEmpowered")).code).toBe(
      "condition_not_met",
    );
  });

  it("empowers for [1] and exhaust, then Adds 2 Energy instead", () => {
    const { game, gear } = staged();
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    activate(game, gear, "kw:empower:0");
    resolveAll(game);
    expect(game.state.cards[gear]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(rejectionOf(() => activate(game, gear, "addOneEnergy")).code).toBe("condition_not_met");

    readyEgg(game, gear);
    activate(game, gear, "addTwoEnergyEmpowered");
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
  });

  it("cannot pay Empower while exhausted or without Energy", () => {
    const exhausted = makeGame({ p1: { base: [egg.id] } }, defs);
    const [exhaustedGear] = namedIn(exhausted, "p1", "base", egg.id);
    exhausted.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.cards[exhaustedGear!]!.exhausted = true;
    });
    expect(rejectionOf(() => activate(exhausted, exhaustedGear!, "kw:empower:0")).code).toBe(
      "card_exhausted",
    );

    const broke = makeGame({ p1: { base: [egg.id] } }, defs);
    const [brokeGear] = namedIn(broke, "p1", "base", egg.id);
    expect(rejectionOf(() => activate(broke, brokeGear!, "kw:empower:0")).code).toBe(
      "cannot_pay_cost",
    );
  });
});
