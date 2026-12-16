import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  isAssignedLast,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema, objectFilterSchema } from "@/lib/sim/scripts/schema";
import {
  becomeField,
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  type Game,
} from "./lot-330/helpers";

const ACCEPTANCE = [
  "Lotus Trap",
  "Counter Strike",
  "Altar of Blood",
  "Sett - The Boss",
  "Soraka - Wanderer",
  "Smite",
  "Tactical Retreat",
  "Zhonya's Hourglass",
  "Otterpus",
  "Endless Riches",
] as const;

const gust = free("Gust");
const poro = free("Daring Poro");
const incinerate = free("Incinerate");
const deck = (n = 8) => Array<string>(n).fill(gust.id);

function probeDef(
  id: string,
  name: string,
  keywords: readonly { id: string }[] = [],
): CardDefinition {
  return {
    id,
    name,
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    ...(keywords.length === 0 ? {} : { keywords: keywords as CardDefinition["keywords"] }),
  };
}

const killProbe = probeDef("kill-probe", "Kill Probe", [{ id: "reaction" }]);
const KILL_SCRIPT = {
  name: "Kill Probe",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
const stunProbe = probeDef("stun-probe", "Stun Probe", [{ id: "reaction" }]);
const STUN_SCRIPT = {
  name: "Stun Probe",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "stun", target: { bound: "target" } },
    ],
  },
};
const mightProbe = probeDef("might-probe", "Might Probe", [{ id: "reaction" }]);
const MIGHT_SCRIPT = {
  name: "Might Probe",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "giveMight", target: { bound: "target" }, amount: 2, duration: "thisTurn" },
    ],
  },
};
const drawProbe = probeDef("draw-probe", "Draw Probe", [{ id: "reaction" }]);
const DRAW_SCRIPT = {
  name: "Draw Probe",
  abilities: [],
  effect: { kind: "draw", amount: 1 },
};

function answer(game: Game, pick: readonly CardInstanceId[] = []) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return pick.length > 0 ? pick : [decision.options[0]];
    if (decision.kind === "yesNo") return true;
    if (decision.kind === "chooseMode") return [String(decision.options[0])];
    if (decision.kind === "orderItems") return decision.options;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("E14 (#306): schema and card registration", () => {
  it("registers every acceptance card and marks it Trainer-ready", () => {
    for (const name of ACCEPTANCE) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("accepts the new condition and filter fields", () => {
    expect(conditionSchema.safeParse({ kind: "combat" }).success).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "eventPlayerTurn",
        compare: { op: "lte", value: 2 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "boundMightBelowSource", bound: "event" }).success,
    ).toBe(true);
    expect(objectFilterSchema.safeParse({ type: "unit", buffed: true }).success).toBe(true);
  });
});

describe("Lotus Trap and Counter Strike", () => {
  it("Lotus Trap doubles all damage that would be dealt to the chosen unit this turn", () => {
    const trap = free("Lotus Trap");
    const victim = { ...poro, id: "victim", name: "Victim", might: 10 };
    const game = makeGame(
      {
        p1: { hand: [trap.id, incinerate.id], base: [victim.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(trap, incinerate, poro, victim, gust),
    );
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [victimId!]);
    game.play(trap.id);
    answer(game, [victimId!]);
    expect(namedIn(game, "p1", "trash", trap.id)).toHaveLength(1);
    game.play(incinerate.id);
    answer(game, [victimId!]);
    expect(game.state.cards[victimId!]!.damage).toBe(4);
  });

  it("Counter Strike prevents the next damage and draws 1", () => {
    const strike = free("Counter Strike");
    const victim = { ...poro, id: "victim", name: "Victim", might: 10 };
    const game = makeGame(
      {
        p1: {
          hand: [strike.id, incinerate.id],
          base: [victim.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(strike, incinerate, poro, victim, gust),
    );
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [victimId!]);
    game.play(strike.id);
    answer(game, [victimId!]);
    expect(namedIn(game, "p1", "trash", strike.id)).toHaveLength(1);
    game.play(incinerate.id);
    answer(game, [victimId!]);
    expect(game.state.cards[victimId!]!.damage).toBe(0);
    expect(game.state.players.p1.hand.map((id) => game.state.cards[id]!.defId)).toContain(gust.id);
  });
});

describe("Smite and Tactical Retreat", () => {
  it("Smite deals 3 and banishes the unit instead when it would die this turn", () => {
    const smite = free("Smite");
    const victim = { ...poro, id: "victim", name: "Victim", might: 3 };
    const game = makeGame(
      {
        p1: { hand: [smite.id], mainDeck: deck() },
        p2: { base: [victim.id], mainDeck: deck() },
      },
      defsOf(smite, poro, victim, gust),
    );
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    placeAt(game, 0, "p2", [victimId!]);
    game.play(smite.id);
    answer(game, [victimId!]);
    expect(namedIn(game, "p2", "trash", "victim")).toHaveLength(0);
    expect(namedIn(game, "p2", "banishment", victim.id)).toHaveLength(1);
  });

  it("Tactical Retreat heals, exhausts and recalls the next unit that would die", () => {
    const retreat = free("Tactical Retreat");
    const victim = { ...poro, id: "victim", name: "Victim", might: 2 };
    const game = makeGame(
      {
        p1: {
          hand: [retreat.id, incinerate.id],
          base: [victim.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(retreat, incinerate, poro, victim, gust),
    );
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [victimId!]);
    game.play(retreat.id);
    answer(game, [victimId!]);
    game.play(incinerate.id);
    answer(game, [victimId!]);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(0);
    expect(game.state.players.p1.base).toContain(victimId);
    expect(game.state.cards[victimId!]!.damage).toBe(0);
    expect(game.state.cards[victimId!]!.exhausted).toBe(true);
  });
});

describe("Zhonya's Hourglass", () => {
  it("kills itself instead and recalls the friendly unit exhausted", () => {
    const zhonya = free("Zhonya's Hourglass");
    const ally = { ...poro, id: "ally", name: "Ally", might: 2 };
    const game = makeGame(
      {
        p1: {
          hand: [killProbe.id],
          base: [zhonya.id, ally.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(zhonya, ally, poro, gust, killProbe),
      [KILL_SCRIPT],
    );
    const [zhonyaId] = namedIn(game, "p1", "base", zhonya.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p1", [allyId!]);
    game.play(killProbe.id);
    answer(game, [allyId!]);
    expect(namedIn(game, "p1", "trash", zhonya.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(0);
    expect(game.state.cards[allyId!]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(allyId);
    expect(game.state.cards[zhonyaId!]).toBeUndefined();
  });

  it("does nothing while the gear is not on the board", () => {
    const zhonya = free("Zhonya's Hourglass");
    const game = makeGame(
      {
        p1: { hand: [zhonya.id, killProbe.id], base: [poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(zhonya, poro, gust, killProbe),
      [KILL_SCRIPT],
    );
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    game.play(killProbe.id);
    answer(game, [allyId!]);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
  });
});

describe("Altar of Blood during combat", () => {
  function combatGame(altarOwner: "p1" | "p2", universal: number) {
    const altar = free("Altar of Blood");
    const victim = { ...poro, id: "victim", name: "Victim", might: 2 };
    const game = makeGame(
      {
        p1: { hand: [killProbe.id], mainDeck: deck() },
        p2: { base: [victim.id], mainDeck: deck() },
      },
      defsOf(altar, poro, victim, gust, killProbe),
      [KILL_SCRIPT],
    );
    becomeField(game, 0, "Altar of Blood", altarOwner);
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    placeAt(game, 0, "p2", [victimId!]);
    const battlefield = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = altarOwner;
      draft.cards[battlefield]!.controller = altarOwner;
      draft.cards[victimId!]!.controller = "p2";
      draft.showdown = {
        battlefield,
        kind: "combat",
        focus: "p1",
        focusPasses: [],
        combat: {
          attacker: "p2",
          defender: "p1",
          designations: { [victimId!]: "attacker" },
          step: "showdown",
        },
      };
      draft.runePools.p2.universal = universal;
    });
    return { game, victimId: victimId! };
  }

  it("lets the affected unit's controller pay 3 Power to heal, exhaust and recall it", () => {
    const { game, victimId } = combatGame("p1", 3);
    game.play(killProbe.id);
    answer(game, [victimId]);
    expect(game.state.cards[victimId]!.damage).toBe(0);
    expect(game.state.cards[victimId]!.exhausted).toBe(true);
    expect(game.state.players.p2.base).toContain(victimId);
    expect(namedIn(game, "p2", "trash", "victim")).toHaveLength(0);
    expect(game.state.runePools.p2.universal).toBe(0);
  });

  it("asks the affected seat, not the battlefield controller", () => {
    const { game, victimId } = combatGame("p1", 3);
    let asked: string | undefined;
    game.play(killProbe.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [victimId];
      if (decision.kind === "yesNo") {
        asked = decision.seat;
        return true;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(asked).toBe("p2");
  });

  it("declines or cannot pay: the unit dies normally", () => {
    const { game, victimId } = combatGame("p1", 0);
    game.play(killProbe.id);
    answer(game, [victimId]);
    expect(namedIn(game, "p2", "trash", "victim")).toHaveLength(1);
  });
});

describe("Sett - The Boss", () => {
  function settGame(options: { buffed?: boolean; exhausted?: boolean; universal?: number } = {}) {
    const sett = free("Sett - The Boss");
    const ally = { ...poro, id: "ally", name: "Ally", might: 2 };
    const game = makeGame(
      {
        p1: {
          legend: sett.id,
          hand: [killProbe.id],
          base: [ally.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(sett, ally, poro, gust, killProbe),
      [KILL_SCRIPT],
    );
    const [settId] = namedIn(game, "p1", "legendZone", sett.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p1", [allyId!]);
    game.edit((draft) => {
      if (options.buffed ?? true) draft.cards[allyId!]!.counters = { buff: 1 };
      if (options.exhausted === true) draft.cards[settId!]!.exhausted = true;
      draft.runePools.p1.universal = options.universal ?? 1;
    });
    return { game, settId: settId!, allyId: allyId! };
  }

  it("pays [rainbow] and exhausts Sett to spend the buff and recall the unit exhausted", () => {
    const { game, settId, allyId } = settGame();
    game.play(killProbe.id);
    answer(game, [allyId]);
    expect(game.state.cards[settId]!.exhausted).toBe(true);
    expect(game.state.cards[allyId]!.counters?.buff).toBeUndefined();
    expect(game.state.cards[allyId]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(allyId);
    expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(0);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("does not apply without a buff, with Sett exhausted, or without the Power", () => {
    for (const options of [{ buffed: false }, { exhausted: true }, { universal: 0 }] as const) {
      const { game, allyId } = settGame(options);
      game.play(killProbe.id);
      answer(game, [allyId]);
      expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(1);
      expect(game.state.players.p1.base).not.toContain(allyId);
    }
  });

  it("readies when you conquer", () => {
    const sett = free("Sett - The Boss");
    const game = makeGame(
      {
        p1: { legend: sett.id, base: [poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(sett, poro, gust),
    );
    const [settId] = namedIn(game, "p1", "legendZone", sett.id);
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.cards[settId!]!.exhausted = true;
    });
    conquerWith(game, [allyId!]);
    answer(game);
    expect(game.state.cards[settId!]!.exhausted).toBe(false);
  });
});

describe("Soraka - Wanderer", () => {
  function sorakaGame(options: { allyMight?: number; allyAtBase?: boolean } = {}) {
    const soraka = free("Soraka - Wanderer");
    const ally = {
      ...poro,
      id: "ally",
      name: "Ally",
      might: options.allyMight ?? 2,
    };
    const game = makeGame(
      {
        p1: {
          hand: [killProbe.id],
          base: [soraka.id, ally.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(soraka, ally, poro, gust, killProbe),
      [KILL_SCRIPT],
    );
    const [sorakaId] = namedIn(game, "p1", "base", soraka.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    if (options.allyAtBase === true) {
      placeAt(game, 0, "p1", [sorakaId!]);
    } else {
      placeAt(game, 0, "p1", [sorakaId!, allyId!]);
    }
    return { game, sorakaId: sorakaId!, allyId: allyId! };
  }

  it("must be assigned combat damage last", () => {
    const { game, sorakaId } = sorakaGame();
    expect(isAssignedLast(game.state, game.defs, sorakaId, DEFAULT_RULES.effectProviders)).toBe(
      true,
    );
  });

  it("saves another friendly unit here with less Might, healing, exhausting and recalling it", () => {
    const { game, allyId } = sorakaGame();
    game.play(killProbe.id);
    answer(game, [allyId]);
    expect(game.state.cards[allyId]!.damage).toBe(0);
    expect(game.state.cards[allyId]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(allyId);
    expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(0);
  });

  it("does not save a unit with Might equal to or greater than Soraka's", () => {
    const { game, allyId } = sorakaGame({ allyMight: 4 });
    game.play(killProbe.id);
    answer(game, [allyId]);
    expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(1);
  });

  it("does not save a unit not at Soraka's location", () => {
    const { game, allyId } = sorakaGame({ allyAtBase: true });
    game.play(killProbe.id);
    answer(game, [allyId]);
    expect(namedIn(game, "p1", "trash", "ally")).toHaveLength(1);
  });
});

describe("Otterpus", () => {
  it("replaces a point from conquering on a player's first or second turn with a draw", () => {
    const otter = free("Otterpus");
    const game = makeGame(
      {
        p1: { base: [otter.id, poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(otter, poro, gust),
    );
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    const handBefore = game.state.players.p1.hand.length;
    conquerWith(game, [allyId!]);
    answer(game);
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p1.hand).toHaveLength(handBefore + 1);
    expect(game.state.scoredThisTurn.p1).toHaveLength(1);
  });

  it("does not replace the point on the player's third turn", () => {
    const otter = free("Otterpus");
    const game = makeGame(
      {
        p1: { base: [otter.id, poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(otter, poro, gust),
    );
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.turn.turnsStarted.p1 = 3;
    });
    const handBefore = game.state.players.p1.hand.length;
    conquerWith(game, [allyId!]);
    answer(game);
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.players.p1.hand).toHaveLength(handBefore);
  });
});

describe("E14 events: wouldDraw, wouldStun, wouldGiveMight, wouldGoToTrash, wouldScore, order", () => {
  const guard = free("Vanguard Sergeant");

  it("supports wouldDraw replacements", () => {
    const probe = probeDef("no-draw-probe", "No Draw Probe");
    const script = {
      name: "No Draw Probe",
      abilities: [
        {
          id: "noDraw",
          kind: "replacement",
          event: "wouldDraw",
          filter: {},
          condition: { kind: "turn", whose: "yours" },
          mode: "instead",
          replaceWith: [{ kind: "gainPoint", amount: 1 }],
        },
      ],
    };
    const game = makeGame(
      {
        p1: { base: [probe.id], hand: [drawProbe.id], mainDeck: deck(3) },
        p2: { mainDeck: deck(3) },
      },
      defsOf(probe, drawProbe, gust),
      [script, DRAW_SCRIPT],
    );
    game.play(drawProbe.id);
    answer(game);
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("supports wouldStun and wouldGiveMight cancellation", () => {
    const probe = probeDef("ward-probe", "Ward Probe");
    const script = {
      name: "Ward Probe",
      abilities: [
        {
          id: "noStun",
          kind: "replacement",
          event: "wouldStun",
          filter: {},
          mode: "instead",
          replaceWith: "skip",
        },
      ],
    };
    const mightWard = probeDef("might-ward", "Might Ward");
    const mightScript = {
      name: "Might Ward",
      abilities: [
        {
          id: "noMight",
          kind: "replacement",
          event: "wouldGiveMight",
          filter: {},
          mode: "instead",
          replaceWith: "skip",
        },
      ],
    };
    const game = makeGame(
      {
        p1: {
          hand: [stunProbe.id, mightProbe.id],
          base: [probe.id, mightWard.id, guard.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(probe, mightWard, stunProbe, mightProbe, guard, gust),
      [script, mightScript, STUN_SCRIPT, MIGHT_SCRIPT],
    );
    const [guardId] = namedIn(game, "p1", "base", guard.id);
    placeAt(game, 0, "p1", [guardId!]);
    const before = getMight(game.state, game.defs, guardId!, DEFAULT_RULES.effectProviders);
    game.play(stunProbe.id);
    answer(game, [guardId!]);
    expect(game.state.cards[guardId!]!.stunned).toBeUndefined();
    game.play(mightProbe.id);
    answer(game, [guardId!]);
    expect(getMight(game.state, game.defs, guardId!, DEFAULT_RULES.effectProviders)).toBe(before);
  });

  it("supports wouldGoToTrash destination edits", () => {
    const probe = probeDef("banish-probe", "Banish Probe");
    const script = {
      name: "Banish Probe",
      abilities: [
        {
          id: "banishInstead",
          kind: "replacement",
          event: "wouldGoToTrash",
          filter: {},
          mode: "as",
          replaceWith: [{ kind: "modifyEvent", destination: "banishment" }],
        },
      ],
    };
    const attack = free("Incinerate");
    const game = makeGame(
      {
        p1: { hand: [attack.id], base: [probe.id, poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(probe, attack, poro, gust),
      [script],
    );
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [allyId!]);
    game.play(attack.id);
    answer(game, [allyId!]);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(1);
  });

  it("supports modifying points on wouldScore", () => {
    const probe = probeDef("bonus-point-probe", "Bonus Point Probe");
    const script = {
      name: "Bonus Point Probe",
      abilities: [
        {
          id: "doublePoint",
          kind: "replacement",
          event: "wouldScore",
          filter: {},
          mode: "as",
          replaceWith: [{ kind: "modifyEvent", points: 2 }],
        },
      ],
    };
    const game = makeGame(
      {
        p1: { base: [probe.id, poro.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(probe, poro, gust),
      [script],
    );
    const [allyId] = namedIn(game, "p1", "base", poro.id);
    conquerWith(game, [allyId!]);
    answer(game);
    expect(game.state.players.p1.points).toBe(2);
  });

  it("asks the affected player to order multiple replacements and replays deterministically", () => {
    const recallGear = probeDef("recall-gear", "Recall Gear");
    const banishGear = probeDef("banish-gear", "Banish Gear");
    const recallScript = {
      name: "Recall Gear",
      abilities: [
        {
          id: "recallInstead",
          kind: "replacement",
          event: "kill",
          filter: { type: "unit", controller: "friendly" },
          mode: "instead",
          replaceWith: [{ kind: "recall", target: { bound: "event" } }],
        },
      ],
    };
    const banishScript = {
      name: "Banish Gear",
      abilities: [
        {
          id: "banishInstead",
          kind: "replacement",
          event: "kill",
          filter: { type: "unit", controller: "friendly" },
          mode: "instead",
          replaceWith: [{ kind: "banish", target: { bound: "event" } }],
        },
      ],
    };
    const run = (pick: string) => {
      const game = makeGame(
        {
          p1: {
            hand: [killProbe.id],
            base: [recallGear.id, banishGear.id, poro.id],
            mainDeck: deck(),
          },
          p2: { mainDeck: deck() },
        },
        defsOf(recallGear, banishGear, poro, killProbe, gust),
        [recallScript, banishScript, KILL_SCRIPT],
      );
      const [allyId] = namedIn(game, "p1", "base", poro.id);
      placeAt(game, 0, "p1", [allyId!]);
      game.play(killProbe.id);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") return [allyId!];
        if (decision.kind === "chooseMode") {
          expect(decision.seat).toBe("p1");
          expect(decision.params.replacementOrder).toBeDefined();
          return [pick];
        }
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      return game.state;
    };
    const banishFirst = run("0");
    expect(namedInState(banishFirst, "p1", "banishment", poro.id)).toHaveLength(1);
    expect(namedInState(banishFirst, "p1", "base", poro.id)).toHaveLength(0);
    const recallFirst = run("1");
    expect(namedInState(recallFirst, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedInState(recallFirst, "p1", "banishment", poro.id)).toHaveLength(0);
    expect(hashState(run("0"))).toBe(hashState(banishFirst));
  });
});

function namedInState(
  state: Game["state"],
  seat: "p1" | "p2",
  zone: "base" | "hand" | "trash" | "banishment",
  defId: string,
) {
  return state.players[seat][zone].filter((id) => state.cards[id]?.defId === defId);
}
