import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  hashState,
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema, triggerConditionSchema } from "@/lib/sim/scripts/schema";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./lot-387/helpers";

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const simple = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...(type === "unit" ? { might: 1 } : {}),
  ...extra,
});

const filler = simple("filler", "unit");
const deck = (n = 8) => Array<string>(n).fill(filler.id);

/** Answers pending decisions until the chain settles; chooseMode picks by index, chooseObjects by callback. */
function drive(
  game: Game,
  choices: {
    modes?: readonly (readonly string[])[];
    objects?: readonly (readonly string[])[];
    yes?: boolean;
  } = {},
) {
  let modeIndex = 0;
  let objectIndex = 0;
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseMode") {
        game.decide([...(choices.modes?.[modeIndex++] ?? ["0"])]);
      } else if (decision.kind === "chooseObjects") {
        game.decide([...(choices.objects?.[objectIndex++] ?? [])]);
      } else if (decision.kind === "yesNo") {
        game.decide(choices.yes ?? true);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("issue #304: schema, conditions and registration", () => {
  it("accepts the new conditions and first/nth triggers, rejecting bad shapes", () => {
    expect(
      conditionSchema.safeParse({
        kind: "playedThisTurn",
        whose: "you",
        type: "unit",
        token: false,
        compare: { op: "gte", value: 1 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "chosenCount",
        whose: "you",
        target: { type: ["unit", "gear"], controller: "enemy" },
        source: "spellOrUnitAbility",
        compare: { op: "gte", value: 2 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "spentAtLeast",
        whose: "you",
        resource: "energy",
        on: "spell",
        compare: { op: "gte", value: 4 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "firstTime",
        event: "drawn",
        whose: "you",
        perTurn: "turn",
      }).success,
    ).toBe(true);
    expect(
      triggerConditionSchema.safeParse({ event: "cardPlayed", player: "you", nth: 2 }).success,
    ).toBe(true);
    expect(triggerConditionSchema.safeParse({ event: "unitKilled", first: true }).success).toBe(
      true,
    );
    expect(triggerConditionSchema.safeParse({ event: "cardPlayed", nth: 0 }).success).toBe(false);
    expect(
      conditionSchema.safeParse({ kind: "firstTime", event: "nonsense", whose: "you" }).success,
    ).toBe(false);
  });

  it("registers every acceptance card and marks it Trainer-ready", () => {
    const lot = [
      "Astral Heron",
      "Darius - Trifarian",
      "Frigid Jewel",
      "Ezreal - Prodigal Explorer",
      "Jhin - Meticulous Killer",
      "Swain - Visionary",
      "Udyr - Wildman",
      "Wraith of Echoes",
    ];
    for (const name of lot) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Astral Heron", () => {
  const heron = free("Astral Heron");
  const first = simple("first", "unit");
  const big = simple("big", "gear", { energyCost: 2, powerCost: ["fury", "fury"] });

  it("discounts the next card by 2 Energy and 2 Power after the first card of the turn", () => {
    const game = makeGame(
      {
        p1: { base: [heron.id], hand: [first.id, big.id, big.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(heron, first, big, filler),
    );
    const [heronId] = namedIn(game, "p1", "base", heron.id);
    placeAt(game, 0, "p1", [heronId!]);
    // No Runes: the first card is free and the next big card is free only with the discount.
    game.play(first.id);
    drive(game);
    expect(game.state.delayed.length).toBeGreaterThan(0);
    game.play(big.id);
    expect(game.state.players.p1.base.some((id) => game.state.cards[id]!.defId === big.id)).toBe(
      true,
    );
    expect(() => game.play(big.id)).toThrow(/pool has 0|Needs/);
  });

  it("does not trigger when it is not at a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [heron.id], hand: [first.id, big.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(heron, first, big, filler),
    );
    game.play(first.id);
    drive(game);
    expect(game.state.delayed).toHaveLength(0);
    expect(() => game.play(big.id)).toThrow(/pool has 0|Needs/);
  });
});

describe("Darius - Trifarian", () => {
  const darius = def("Darius - Trifarian");
  const card = simple("card", "unit");

  it("triggers only on the second card you play each turn", () => {
    const game = makeGame(
      {
        p1: { base: [darius.id], hand: [card.id, card.id, card.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(darius, card, filler),
    );
    const [dariusId] = namedIn(game, "p1", "base", darius.id);
    game.edit((draft) => {
      draft.cards[dariusId!]!.exhausted = true;
    });
    expect(mightOf(game, dariusId!)).toBe(5);
    game.play(card.id);
    drive(game);
    expect(mightOf(game, dariusId!)).toBe(5);
    expect(game.state.cards[dariusId!]!.exhausted).toBe(true);
    game.play(card.id);
    drive(game);
    expect(mightOf(game, dariusId!)).toBe(7);
    expect(game.state.cards[dariusId!]!.exhausted).toBe(false);
    game.play(card.id);
    drive(game);
    expect(mightOf(game, dariusId!)).toBe(7);
  });
});

describe("Frigid Jewel", () => {
  const jewel = free("Frigid Jewel");
  const unit = simple("ally", "unit");
  const drawOne = simple("drawOne", "spell", { effect: { kind: "draw", amount: 1 } });

  it("gives a friendly unit +2 Might on the second card drawn this turn", () => {
    const game = makeGame(
      {
        p1: {
          base: [jewel.id, unit.id],
          hand: [drawOne.id, drawOne.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(jewel, unit, drawOne, filler),
    );
    const [ally] = namedIn(game, "p1", "base", unit.id);
    game.play(drawOne.id);
    drive(game);
    expect(mightOf(game, ally!)).toBe(1);
    expect(game.state.turnCounters.drawn.p1).toBe(1);
    game.play(drawOne.id);
    drive(game, { objects: [[ally!]] });
    expect(game.state.turnCounters.drawn.p1).toBe(2);
    expect(mightOf(game, ally!)).toBe(3);
  });
});

describe("Ezreal - Prodigal Explorer", () => {
  const ezreal = def("Ezreal - Prodigal Explorer");
  const enemyUnit = simple("enemyUnit", "unit");
  const mark = simple("mark", "spell", {
    effect: {
      kind: "choose",
      filter: { type: "unit", controller: "enemy" },
      count: { exact: 1 },
      bind: "target",
    },
  });

  it("draws only after choosing enemy units/gear twice this turn with spells or unit abilities", () => {
    const game = makeGame(
      {
        p1: { legend: ezreal.id, hand: [mark.id, mark.id], mainDeck: deck() },
        p2: { base: [enemyUnit.id], mainDeck: deck() },
      },
      defsOf(ezreal, enemyUnit, mark, filler),
    );
    const [ezrealId] = namedIn(game, "p1", "legendZone", ezreal.id);
    const [enemy] = namedIn(game, "p2", "base", enemyUnit.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: ezrealId!,
          abilityId: "drawIfChosenTwice",
        }),
      ).code,
    ).toBe("condition_not_met");

    game.play(mark.id);
    if (game.state.pendingDecision !== null) game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(1);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: ezrealId!,
          abilityId: "drawIfChosenTwice",
        }),
      ).code,
    ).toBe("condition_not_met");

    game.play(mark.id);
    if (game.state.pendingDecision !== null) game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(2);
    const handBefore = game.state.players.p1.hand.length;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: ezrealId!,
      abilityId: "drawIfChosenTwice",
    });
    resolveAll(game);
    expect(game.state.players.p1.hand.length).toBe(handBefore + 1);
  });
});

describe("Jhin - Meticulous Killer", () => {
  const jhin = def("Jhin - Meticulous Killer");
  const bigSpell = simple("bigSpell", "spell", { energyCost: 4, domains: ["mind"] });

  it("costs only [mind] after spending 4+ Energy on a spell this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [jhin.id, bigSpell.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(jhin, bigSpell, filler),
    );
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    expect(() => game.play(jhin.id)).toThrow(/pool has 0|Needs/);
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
    });
    game.play(bigSpell.id);
    resolveAll(game);
    expect(game.state.turnCounters.energySpentOnSpells.p1).toBe(4);
    game.play(jhin.id);
    drive(game);
    expect(game.state.players.p1.base.some((id) => game.state.cards[id]!.defId === jhin.id)).toBe(
      true,
    );
  });
});

describe("Swain - Visionary", () => {
  const swain = free("Swain - Visionary");
  const unit = simple("unit", "unit");
  const gear = simple("gear", "gear");
  const spell = simple("spell", "spell");

  it("scores 1 point on conquer only after a non-token unit, a non-token gear and a spell", () => {
    const setup = () =>
      makeGame(
        {
          p1: {
            base: [swain.id],
            hand: [unit.id, gear.id, spell.id],
            mainDeck: deck(),
          },
          p2: { mainDeck: deck() },
        },
        defsOf(swain, unit, gear, spell, filler),
      );
    const partial = setup();
    partial.play(unit.id);
    partial.play(gear.id);
    resolveAll(partial);
    const [swainPartial] = namedIn(partial, "p1", "base", swain.id);
    partial.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [swainPartial!],
      destination: { kind: "battlefield", id: partial.state.battlefields[0]!.card },
    });
    partial.apply({ type: "passFocus", seat: "p1" });
    partial.apply({ type: "passFocus", seat: "p2" });
    drive(partial);
    expect(partial.state.players.p1.points).toBe(1); // conquer point only, no Swain point

    const full = setup();
    full.play(unit.id);
    full.play(gear.id);
    full.play(spell.id);
    resolveAll(full);
    const [swainFull] = namedIn(full, "p1", "base", swain.id);
    full.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [swainFull!],
      destination: { kind: "battlefield", id: full.state.battlefields[0]!.card },
    });
    full.apply({ type: "passFocus", seat: "p1" });
    full.apply({ type: "passFocus", seat: "p2" });
    drive(full);
    expect(full.state.players.p1.points).toBe(2);
  });
});

describe("Udyr - Wildman", () => {
  const udyr = free("Udyr - Wildman");
  const enemy = simple("enemy", "unit", { might: 4 });

  it("spends a buff and excludes modes already chosen this turn", () => {
    const game = makeGame(
      { p1: { base: [udyr.id], mainDeck: deck() }, p2: { base: [enemy.id], mainDeck: deck() } },
      defsOf(udyr, enemy, filler),
    );
    const [udyrId] = namedIn(game, "p1", "base", udyr.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    game.edit((draft) => {
      draft.cards[udyrId!]!.counters = { buff: 1 };
      draft.cards[udyrId!]!.exhausted = true;
    });

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: udyrId!,
      abilityId: "spendBuffChooseMode",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    const firstModes = game.state.pendingDecision!.options as string[];
    expect(firstModes).toEqual(["0", "1", "2", "3"]);
    game.decide(["2"]); // Ready me
    drive(game);
    expect(game.state.cards[udyrId!]!.exhausted).toBe(false);
    expect(game.state.cards[udyrId!]!.counters).toBeUndefined();

    game.edit((draft) => {
      draft.cards[udyrId!]!.counters = { buff: 1 };
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: udyrId!,
      abilityId: "spendBuffChooseMode",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    expect(game.state.pendingDecision!.options).toEqual(["0", "1", "3"]);
    game.decide(["3"]); // Give me [Ganking] this turn
    drive(game);
    expect(hasKeyword(game.state, game.defs, udyrId!, "ganking", providers)).toBe(true);
  });

  it("deals 2 to a chosen unit at a battlefield in its first mode", () => {
    const game = makeGame(
      { p1: { base: [udyr.id], mainDeck: deck() }, p2: { base: [enemy.id], mainDeck: deck() } },
      defsOf(udyr, enemy, filler),
    );
    const [udyrId] = namedIn(game, "p1", "base", udyr.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    game.edit((draft) => {
      draft.cards[udyrId!]!.counters = { buff: 1 };
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: udyrId!,
      abilityId: "spendBuffChooseMode",
    });
    game.decide(["0"]);
    drive(game, { objects: [[enemyId!]] });
    expect(game.state.cards[enemyId!]!.damage).toBe(2);
  });
});

describe("Wraith of Echoes", () => {
  const wraith = free("Wraith of Echoes");
  const victim = simple("victim", "unit");
  const killFriendly = simple("killFriendly", "spell", {
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "unit",
        },
        { kind: "kill", target: { bound: "unit" } },
      ],
    },
  });

  it("draws only on the first friendly unit death each turn", () => {
    const game = makeGame(
      {
        p1: {
          base: [wraith.id, victim.id, victim.id],
          hand: [killFriendly.id, killFriendly.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(wraith, victim, killFriendly, filler),
    );
    const victims = namedIn(game, "p1", "base", victim.id);
    const handBefore = game.state.players.p1.hand.length;
    game.play(killFriendly.id);
    if (game.state.pendingDecision !== null) game.decide([victims[0]!]);
    drive(game);
    // Draw from the spell is not here; the kill spell itself is a card; Wraith drew 1.
    expect(game.state.turnCounters.unitDied.p1).toBe(1);
    expect(game.state.players.p1.hand.length).toBeGreaterThanOrEqual(handBefore - 1 + 1);
    const afterFirst = game.state.players.p1.hand.length;
    game.play(killFriendly.id);
    if (game.state.pendingDecision !== null) game.decide([victims[1]!]);
    drive(game);
    expect(game.state.turnCounters.unitDied.p1).toBe(2);
    expect(game.state.players.p1.hand.length).toBe(afterFirst - 1);
  });
});

describe("turn counters: reset on extra turns and projection", () => {
  const warp = simple("warp", "spell", { effect: { kind: "takeExtraTurn" } });
  const unit = simple("unit", "unit");

  it("resets counters when an Additional Turn starts and keeps them out of hidden info", () => {
    const game = makeGame(
      { p1: { hand: [unit.id, warp.id], mainDeck: deck() }, p2: { mainDeck: deck() } },
      defsOf(unit, warp, filler),
    );
    game.play(unit.id);
    resolveAll(game);
    expect(game.state.turnCounters.cardPlayed.p1.total).toBe(1);
    const projected = projectState(game.state, "p2");
    expect(projected.turnCounters.cardPlayed.p1.total).toBe(1);
    expect(hashState(projected)).toBe(hashState(projectState(game.state, "p2")));
    game.play(warp.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.turn.extraTurn).toBeDefined();
    expect(game.state.turnCounters.cardPlayed.p1.total).toBe(0);
    expect(game.state.turnCounters.energySpent.p1).toBe(0);
  });

  it("replays deterministically with the same turn counters", () => {
    const fresh = () => {
      const game = makeGame(
        { p1: { hand: [unit.id], mainDeck: deck() }, p2: { mainDeck: deck() } },
        defsOf(unit, warp, filler),
      );
      const cardId = game.state.players.p1.hand.find(
        (id) => game.state.cards[id]!.defId === unit.id,
      )!;
      game.apply({ type: "playCard", seat: "p1", cardId });
      return game.state;
    };
    const first = fresh();
    const second = fresh();
    expect(first.turnCounters.cardPlayed.p1.total).toBe(1);
    expect(first.turnCounters).toEqual(second.turnCounters);
    expect(hashState(first)).toBe(hashState(second));
  });
});
