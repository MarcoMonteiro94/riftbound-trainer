import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const nasus = free("Nasus - Curator of the Sands");
const rune = def("Fury Rune");
const gust = free("Gust");

const expensiveUnit: CardDefinition = {
  id: "expensive-test-unit",
  name: "Expensive Test Unit",
  type: "unit",
  domains: ["calm"],
  energyCost: 7,
  powerCost: [],
  might: 4,
  tags: [],
};
const cheapUnit: CardDefinition = {
  id: "cheap-test-unit",
  name: "Cheap Test Unit",
  type: "unit",
  domains: ["calm"],
  energyCost: 6,
  powerCost: [],
  might: 2,
  tags: [],
};
const expensiveGear: CardDefinition = {
  id: "expensive-test-gear",
  name: "Expensive Test Gear",
  type: "gear",
  domains: ["calm"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const cheapGear: CardDefinition = {
  id: "cheap-test-gear",
  name: "Cheap Test Gear",
  type: "gear",
  domains: ["calm"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};

const gearScripts = [
  {
    name: "Expensive Test Gear",
    abilities: [
      {
        id: "big",
        kind: "activated",
        cost: { energy: 7 },
        alternativeCosts: [{ energy: 0 }],
        effect: { kind: "gainXp", amount: 1 },
      },
    ],
  },
  {
    name: "Cheap Test Gear",
    abilities: [
      {
        id: "small",
        kind: "activated",
        cost: { energy: 0 },
        effect: { kind: "gainXp", amount: 1 },
      },
    ],
  },
];

const defs = defsOf(nasus, rune, gust, expensiveUnit, cheapUnit, expensiveGear, cheapGear);

function staged(options: {
  hand?: string[];
  base?: string[];
  energy?: number;
  runes?: number;
  exhausted?: boolean;
}) {
  const game = makeGame(
    {
      p1: {
        legend: nasus.id,
        hand: options.hand ?? [],
        base: options.base ?? [],
        exhaustedRunes: Array<string>(options.runes ?? 3).fill(rune.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        hand: [expensiveUnit.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
    gearScripts,
  );
  game.edit((draft) => {
    draft.runePools.p1.energy = options.energy ?? 7;
    if (options.exhausted === true) {
      const [legend] = draft.players.p1.legendZone;
      draft.cards[legend!]!.exhausted = true;
    }
  });
  return game;
}

function drive(game: Game, yes: boolean, picks = 2) {
  const decisions: string[] = [];
  driveWith(game, (decision) => {
    decisions.push(decision.kind);
    if (decision.kind === "yesNo") {
      const options = (decision as { options?: readonly boolean[] }).options;
      return options !== undefined && !options.includes(yes) ? !yes : yes;
    }
    if (decision.kind === "chooseObjects") {
      return (decision.options as readonly string[]).slice(0, picks);
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return decisions;
}

const exhaustedRunes = (game: Game) =>
  namedIn(game, "p1", "base", rune.id).filter((id) => game.state.cards[id]!.exhausted === true)
    .length;
const readyRunes = (game: Game) =>
  namedIn(game, "p1", "base", rune.id).filter((id) => game.state.cards[id]!.exhausted !== true)
    .length;

describe("Nasus - Curator of the Sands: when you play a unit, gear, or activated ability with Energy cost 7 or more, you may exhaust me to ready up to 2 runes.", () => {
  it("is registered with both optional triggers and the exhaust cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Nasus - Curator of the Sands")).toBe(true);
    expect(CARD_SCRIPTS["Nasus - Curator of the Sands"]!.abilities).toMatchObject([
      {
        id: "onPlayExpensiveCard",
        kind: "triggered",
        optional: true,
        trigger: {
          event: "cardPlayed",
          player: "you",
          filter: { type: ["unit", "gear"], cost: { op: "gte", value: 7 } },
        },
        cost: { exhaustSelf: true },
      },
      {
        id: "onActivatedExpensiveAbility",
        kind: "triggered",
        optional: true,
        trigger: {
          event: "abilityActivated",
          player: "you",
          abilityCost: { op: "gte", value: 7 },
        },
        cost: { exhaustSelf: true },
      },
    ]);
  });

  it("may exhaust itself to ready up to 2 runes when you play a unit with Energy cost 7", () => {
    const game = staged({ hand: [expensiveUnit.id] });
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    game.play(expensiveUnit.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    const decisions = drive(game, true, 2);
    expect(decisions).toContain("yesNo");
    expect(decisions).toContain("chooseObjects");
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", expensiveUnit.id)).toHaveLength(1);
    expect(exhaustedRunes(game)).toBe(1);
    expect(readyRunes(game)).toBe(2);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("declining leaves Nasus ready and the runes exhausted", () => {
    const game = staged({ hand: [expensiveUnit.id] });
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    game.play(expensiveUnit.id);
    drive(game, false);
    expect(game.state.cards[legend!]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toBe(3);
    expect(readyRunes(game)).toBe(0);
  });

  it("does not trigger for a unit below Energy cost 7", () => {
    const game = staged({ hand: [cheapUnit.id], energy: 6 });
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    game.play(cheapUnit.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[legend!]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toBe(3);
  });

  it("triggers for an activated ability with Energy cost 7, not for cost 0", () => {
    const big = staged({ base: [expensiveGear.id], energy: 7 });
    const [bigLegend] = namedIn(big, "p1", "legendZone", nasus.id);
    const [bigGear] = namedIn(big, "p1", "base", expensiveGear.id);
    big.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: bigGear!,
      abilityId: "big",
      costChoice: 0,
    });
    const decisions = drive(big, true, 2);
    expect(decisions).toContain("yesNo");
    expect(big.state.cards[bigLegend!]!.exhausted).toBe(true);
    expect(exhaustedRunes(big)).toBe(1);
    expect(readyRunes(big)).toBe(2);

    const small = staged({ base: [cheapGear.id], energy: 7 });
    const [smallLegend] = namedIn(small, "p1", "legendZone", nasus.id);
    const [smallGear] = namedIn(small, "p1", "base", cheapGear.id);
    small.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: smallGear!,
      abilityId: "small",
    });
    expect(drive(small, true)).not.toContain("yesNo");
    expect(small.state.cards[smallLegend!]!.exhausted).toBe(false);
    expect(exhaustedRunes(small)).toBe(3);
  });

  it("reads the activated ability's chosen Base Cost", () => {
    const game = staged({ base: [expensiveGear.id], energy: 0 });
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    const [gear] = namedIn(game, "p1", "base", expensiveGear.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "big",
      costChoice: 1,
    });
    expect(drive(game, true)).not.toContain("yesNo");
    expect(game.state.cards[legend!]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toBe(3);
  });

  it("does not trigger when the opponent plays an expensive unit", () => {
    const game = staged({});
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
      draft.runePools.p2.energy = 7;
    });
    game.play(expensiveUnit.id, { seat: "p2" });
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[legend!]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toBe(3);
  });

  it("cannot pay the exhaust cost when already exhausted", () => {
    const game = staged({ hand: [expensiveUnit.id], exhausted: true });
    const [legend] = namedIn(game, "p1", "legendZone", nasus.id);
    game.play(expensiveUnit.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    expect(game.state.pendingDecision!.options).not.toContain(true);
    drive(game, true);
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(exhaustedRunes(game)).toBe(3);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = staged({ hand: [expensiveUnit.id] });
      game.play(expensiveUnit.id);
      drive(game, true, 2);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
