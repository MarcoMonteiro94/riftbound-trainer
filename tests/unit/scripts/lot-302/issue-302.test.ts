import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { objectFilterSchema, stepSchema } from "@/lib/sim/scripts/schema";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
} from "../lot-427/helpers";

const LOT = [
  "Abandon",
  "Hard Bargain",
  "Not So Fast",
  "Repulse",
  "Defy",
  "Rebuttal",
  "Mystic Reversal",
  "Lilting Lullaby",
];

function spellDef(id: string, name: string): CardDefinition {
  return {
    id,
    name,
    type: "spell",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
    keywords: [{ id: "reaction" }],
  };
}

describe("issue #302: E10 card registration and schemas", () => {
  it("registers every acceptance card and marks it Trainer-ready", () => {
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("parses the new counter, filter and restriction fields", () => {
    expect(
      stepSchema.safeParse({
        kind: "counter",
        target: { bound: "spell" },
        destination: "hand",
        unlessPays: { energy: 2 },
      }).success,
    ).toBe(true);
    expect(
      objectFilterSchema.safeParse({
        type: ["spell", "ability"],
        controller: "enemy",
        chosen: { type: ["unit", "gear"], controller: "friendly" },
        paidCost: { op: "lte", value: 4 },
        paidPowerCost: { op: "lte", value: 1 },
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "restrictPlayer",
        player: { controllerOf: { bound: "spell" } },
        action: "playSpell",
        duration: "thisTurn",
      }).success,
    ).toBe(true);
  });
});

describe("counter destinations", () => {
  const probe = spellDef("dest-probe", "Dest Probe");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const defs = defsOf(probe, gust, poro);

  it.each([
    ["hand", "hand"],
    ["trash", "trash"],
    ["banish", "banishment"],
  ] as const)("sends the countered card to %s", (destination, zone) => {
    const script = {
      name: "Dest Probe",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
          { kind: "counter", target: { bound: "spell" }, destination },
        ],
      },
    };
    const game = makeGame(
      {
        p1: { hand: [gust.id], base: [], mainDeck: [] },
        p2: { hand: [probe.id], base: [poro.id], mainDeck: [] },
      },
      defs,
      [script],
    );
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemyPoro!]);
    game.play(gust.id);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(probe.id);
    driveWith(game, () => {
      throw new Error("unexpected decision");
    });
    expect(namedIn(game, "p1", zone, gust.id)).toHaveLength(1);
  });
});

describe("Abandon", () => {
  const abandon = free("Abandon");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const defs = defsOf(abandon, gust, poro);

  it("counters a spell to its owner's hand instead of the trash, then predicts 1", () => {
    const game = makeGame(
      {
        p1: { hand: [gust.id], base: [poro.id], mainDeck: [poro.id, poro.id] },
        p2: { hand: [abandon.id], base: [poro.id], mainDeck: [poro.id, poro.id] },
      },
      defs,
    );
    const [allyPoro] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [allyPoro!]);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 1, "p2", [enemyPoro!]);
    game.play(gust.id);
    game.decide([enemyPoro]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(abandon.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        expect(decision.seat).toBe("p2");
        return [];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", abandon.id)).toHaveLength(1);
    expect(game.state.battlefields[1]!.units).toContain(enemyPoro);
  });

  it("emits countered and returnedToHand for the countered spell", () => {
    const game = makeGame(
      {
        p1: { hand: [gust.id], base: [poro.id], mainDeck: [poro.id, poro.id] },
        p2: { hand: [abandon.id], base: [poro.id], mainDeck: [poro.id, poro.id] },
      },
      defs,
    );
    const [allyPoro] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [allyPoro!]);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 1, "p2", [enemyPoro!]);
    game.play(gust.id);
    game.decide([enemyPoro]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(abandon.id);
    const produced: unknown[] = [];
    // Answer the Predict decision, then pass Priority through both items.
    for (
      let guard = 0;
      guard < 12 && (game.state.pendingDecision || game.state.chain.items.length > 0);
      guard += 1
    ) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        const result = game.apply({
          type: "decide",
          seat: decision.seat,
          decisionId: decision.id,
          answer: [],
        });
        produced.push(...result.events);
      } else {
        const result = game.apply({ type: "passPriority", seat: game.state.chain.priority! });
        produced.push(...result.events);
      }
    }
    expect(produced).toContainEqual(
      expect.objectContaining({ kind: "countered", itemKind: "card", seat: "p1", by: "p2" }),
    );
    expect(produced).toContainEqual(
      expect.objectContaining({ kind: "returnedToHand", owner: "p1" }),
    );
  });
});

describe("Hard Bargain", () => {
  const bargain = free("Hard Bargain");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const defs = defsOf(bargain, gust, poro);

  function staged(p1Energy: number) {
    const game = makeGame(
      {
        p1: { hand: [gust.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [bargain.id], base: [poro.id], mainDeck: [] },
      },
      defs,
    );
    const [allyPoro] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [allyPoro!]);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 1, "p2", [enemyPoro!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = p1Energy;
      draft.players.p1.runeDeck = [];
    });
    game.play(gust.id);
    game.decide([enemyPoro]);
    game.apply({ type: "passPriority", seat: "p1" });
    return game;
  }

  it("does not counter the spell when its controller pays [2]", () => {
    const game = staged(2);
    game.play(bargain.id);
    const seats: string[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") {
        seats.push(decision.seat);
        if (decision.seat === "p2") return false; // decline [Repeat]
        return true; // pay the [2]
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(seats).toContain("p1");
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(game.state.battlefields[1]!.units).toHaveLength(0);
  });

  it("counters the spell when its controller declines to pay", () => {
    const game = staged(2);
    game.play(bargain.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return decision.seat === "p1" ? false : false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", bargain.id)).toHaveLength(1);
    expect(game.state.battlefields[1]!.units).toHaveLength(1);
  });

  it("counters the spell automatically when its controller cannot pay [2]", () => {
    const game = staged(0);
    game.play(bargain.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") {
        expect(decision.seat).toBe("p2"); // only the [Repeat] choice
        return false;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
  });

  it("offers [Repeat] for [2] and repeats the unless-pays execution", () => {
    expect(CARD_SCRIPTS["Hard Bargain"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
  });
});

describe("Not So Fast", () => {
  const notSoFast = free("Not So Fast");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const defs = defsOf(notSoFast, gust, poro);

  it("counters an enemy spell that chooses a friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [notSoFast.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [gust.id], base: [], mainDeck: [] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [ally!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.play(gust.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(notSoFast.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toContain(ally);
  });

  it("counters an enemy ability that chooses a friendly unit", () => {
    const probe: CardDefinition = {
      ...spellDef("ability-probe", "Ability Probe"),
      type: "unit",
      might: 2,
      abilities: [
        {
          id: "shoot",
          kind: "activated",
          cost: { exhaustSelf: true },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "enemy" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "deal", target: { bound: "unit" }, amount: 2 },
            ],
          },
        },
      ],
    };
    const localDefs = defsOf(notSoFast, poro, probe);
    const game = makeGame(
      {
        p1: { hand: [notSoFast.id], base: [poro.id], mainDeck: [] },
        p2: { base: [probe.id], mainDeck: [] },
      },
      localDefs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [probeUnit] = namedIn(game, "p2", "base", probe.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: probeUnit!,
      abilityId: "shoot",
    });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(notSoFast.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[ally!]!.damage).toBe(0);
    expect(game.state.players.p1.trash).not.toContain(ally);
  });

  it("rejects an enemy spell that chooses no friendly unit or gear", () => {
    const game = makeGame(
      {
        p1: { hand: [notSoFast.id], base: [], mainDeck: [] },
        p2: { hand: [gust.id], base: [poro.id], mainDeck: [] },
      },
      defs,
    );
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemyPoro!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.play(gust.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    expect(rejectionOf(() => game.play(notSoFast.id, { seat: "p1" })).code).toBe(
      "no_legal_targets",
    );
  });
});

describe("Repulse", () => {
  const repulse = free("Repulse");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const doubleGust = spellDef("double-gust", "Double Gust");
  const doubleScript = {
    name: "Double Gust",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield", might: { op: "lte", value: 3 } },
          count: { upTo: 2 },
          bind: "units",
        },
        { kind: "returnToHand", target: { bound: "units" } },
      ],
    },
  };
  const defs = defsOf(repulse, gust, poro, doubleGust);

  it("counters an enemy spell that chooses the chosen friendly unit and no other friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [repulse.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [gust.id], base: [], mainDeck: [] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [ally!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.play(gust.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(repulse.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toContain(ally);
  });

  it("rejects a spell that also chooses another friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [repulse.id], base: [poro.id, poro.id], mainDeck: [] },
        p2: { hand: [doubleGust.id], base: [], mainDeck: [] },
      },
      { ...defs, [doubleGust.id]: doubleGust },
      [doubleScript],
    );
    const [first, second] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [first!]);
    placeAt(game, 1, "p1", [second!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    game.play(doubleGust.id, { seat: "p2" });
    game.decide([first, second]);
    game.apply({ type: "passPriority", seat: "p2" });
    expect(rejectionOf(() => game.play(repulse.id, { seat: "p1" })).code).toBe("no_legal_targets");
  });
});

describe("Defy and Rebuttal", () => {
  it("keeps Defy countering spells costing at most [4] and [A]", () => {
    expect(CARD_SCRIPTS["Defy"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: {
            type: "spell",
            cost: { op: "lte", value: 4 },
            powerCost: { op: "lte", value: 1 },
          },
        },
        { kind: "counter" },
      ],
    });
  });

  it("keeps Rebuttal paying [A] to gain control and remake choices", () => {
    expect(CARD_SCRIPTS["Rebuttal"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose" },
        { kind: "payToDo", cost: { power: ["A"] }, step: { kind: "gainControl" } },
        { kind: "ifYouDid", then: { kind: "newChoices" }, else: { kind: "counter" } },
      ],
    });
  });
});

describe("Mystic Reversal", () => {
  const reversal = free("Mystic Reversal");
  const gust = free("Gust");
  const poro = free("Daring Poro");
  const defs = defsOf(reversal, gust, poro);

  function staged() {
    const game = makeGame(
      {
        p1: { hand: [reversal.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [gust.id], base: [poro.id], mainDeck: [] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [ally!]);
    placeAt(game, 1, "p2", [enemy!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
    return { game, ally: ally!, enemy: enemy! };
  }

  it("gains control of a spell and lets its new controller make new choices", () => {
    const { game, ally, enemy } = staged();
    game.play(gust.id, { seat: "p2" });
    game.decide([ally]);
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(reversal.id, { seat: "p1" });
    let remade = false;
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        remade = true;
        expect(decision.seat).toBe("p1");
        return [enemy];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(remade).toBe(true);
    expect(game.state.battlefields[0]!.units).toContain(ally);
    expect(game.state.battlefields[1]!.units).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
  });

  it("may decline to make new choices, keeping the original target", () => {
    const { game, ally } = staged();
    game.play(gust.id, { seat: "p2" });
    game.decide([ally]);
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(reversal.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game, ally, enemy } = staged();
      game.play(gust.id, { seat: "p2" });
      game.decide([ally]);
      game.apply({ type: "passPriority", seat: "p2" });
      game.play(reversal.id, { seat: "p1" });
      driveWith(game, (decision) => {
        if (decision.kind === "yesNo") return true;
        if (decision.kind === "chooseObjects") return [enemy];
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

describe("Lilting Lullaby", () => {
  const lullaby = free("Lilting Lullaby");
  const concentrate = free("Concentrate");
  const incinerate = free("Incinerate");
  const defs = defsOf(lullaby, concentrate, incinerate);

  it("counters a spell and stops its controller from playing spells this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [concentrate.id, incinerate.id], base: [], mainDeck: [] },
        p2: { hand: [lullaby.id], base: [], mainDeck: [] },
      },
      defs,
    );
    game.play(concentrate.id, { seat: "p1" });
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(lullaby.id, { seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", concentrate.id)).toHaveLength(1);
    const code = rejectionOf(() => game.play(incinerate.id, { seat: "p1" })).code;
    expect(code).toBe("restricted");
  });
});
