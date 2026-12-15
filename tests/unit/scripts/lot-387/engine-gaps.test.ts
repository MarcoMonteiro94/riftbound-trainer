import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  type Ability,
  type CardDefinition,
  type Step,
} from "@/lib/sim/engine";
import { buildScriptMap, objectFilterSchema, triggerConditionSchema } from "@/lib/sim/scripts";
import { def, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const gust = free("Gust");
const rune = def("Mind Rune");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");

const watcherDef = (
  id: string,
  ability: Ability,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [ability],
  ...extra,
});

const spellDef = (id: string, effect: Step): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

function drive(game: Game, pick: (options: readonly string[]) => readonly string[] = (o) => o) {
  for (let guard = 0; guard < 80; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([...pick(decision.options as string[])]);
      else if (decision.kind === "yesNo") game.decide(true);
      else throw new Error(`Unexpected decision ${decision.kind}`);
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

describe("#387 DSL gaps: schema", () => {
  it("accepts the new trigger, filter and permission fields", () => {
    const script = {
      name: "Schema Probe",
      abilities: [
        {
          id: "rune",
          kind: "triggered",
          trigger: { event: "runeActivated", ability: "recycle", player: "you", batch: true },
          effect: { kind: "draw", amount: 1 },
        },
        {
          id: "spent",
          kind: "triggered",
          trigger: { event: "countersChanged", counter: "buff", counterChange: "spent" },
          effect: { kind: "draw", amount: 1 },
        },
        {
          id: "filter",
          kind: "triggered",
          trigger: {
            event: "cardPlayed",
            filter: { type: "unit", token: true, attached: false },
          },
          effect: { kind: "draw", amount: 1 },
        },
        {
          id: "permission",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: {
                kind: "permission",
                toLocation: "battlefield",
                occupiedByUnits: "enemy",
                types: ["unit"],
              },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    };
    expect(() => buildScriptMap([script])).not.toThrow();
  });

  it("rejects invalid values", () => {
    expect(
      triggerConditionSchema.safeParse({ event: "runeActivated", ability: "nope" }).success,
    ).toBe(false);
    expect(
      triggerConditionSchema.safeParse({ event: "countersChanged", counterChange: "gone" }).success,
    ).toBe(false);
    expect(objectFilterSchema.safeParse({ type: "unit", attached: "yes" }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ type: "unit", token: 1 }).success).toBe(false);
  });
});

describe("#387 runeActivated ability filter and recycled rune", () => {
  it("triggers only for the named rune ability (recycle, not exhaust)", () => {
    const watcher = watcherDef("runeWatcher", {
      id: "onRecycle",
      kind: "triggered",
      trigger: { event: "runeActivated", ability: "recycle", player: "you" },
      effect: { kind: "draw", amount: 1 },
    });
    const defs = defsOf(watcher, rune, gust);
    const game = makeGame(
      {
        p1: {
          base: [watcher.id],
          runes: [rune.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    game.apply({ type: "activateRune", seat: "p1", runeId: runeId!, ability: "exhaust" });
    drive(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    game.apply({ type: "activateRune", seat: "p1", runeId: runeId!, ability: "recycle" });
    drive(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("#387 batch 'one or more enemy units die'", () => {
  const wipe = spellDef("wipeEnemies", {
    kind: "kill",
    target: { type: "unit", controller: "enemy" },
  });
  const watcher = watcherDef("diesWatcher", {
    id: "oneOrMore",
    kind: "triggered",
    trigger: {
      event: "unitKilled",
      filter: { type: "unit", controller: "enemy" },
      batch: true,
    },
    effect: { kind: "draw", amount: 1 },
  });

  it("triggers once when two enemy units die in the same batch", () => {
    const defs = defsOf(watcher, wipe, sergeant, poro, gust);
    const game = makeGame(
      {
        p1: {
          base: [watcher.id],
          hand: [wipe.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    game.play(wipe.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(hashState(game.state)).toBe(hashState(game.state));
  });
});

describe("#387 targeted exposes event.targets as the subject", () => {
  const targetSpell = spellDef("targetAny", {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
    ],
  });
  const watcher = watcherDef("chooseWatcher", {
    id: "onChooseFriendly",
    kind: "triggered",
    trigger: {
      event: "targeted",
      player: "you",
      filter: { type: "unit", controller: "friendly" },
    },
    effect: { kind: "giveMight", target: { bound: "it" }, amount: 2, duration: "thisTurn" },
  });
  const defs = defsOf(watcher, targetSpell, sergeant);

  it("binds the chosen friendly unit as 'it' and ignores enemy targets", () => {
    const friendlyGame = makeGame(
      {
        p1: { base: [watcher.id, sergeant.id], hand: [targetSpell.id] },
      },
      defs,
    );
    const [unit] = namedIn(friendlyGame, "p1", "base", sergeant.id);
    friendlyGame.play(targetSpell.id);
    friendlyGame.decide([unit!]);
    drive(friendlyGame, (options) => [options[0]!]);
    expect(getMight(friendlyGame.state, friendlyGame.defs, unit!, providers)).toBe(4 + 1 + 2);

    const enemyGame = makeGame(
      {
        p1: { base: [watcher.id], hand: [targetSpell.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(enemyGame, "p2", "base", sergeant.id);
    enemyGame.play(targetSpell.id);
    enemyGame.decide([enemy!]);
    drive(enemyGame, (options) => [options[0]!]);
    expect(getMight(enemyGame.state, enemyGame.defs, enemy!, providers)).toBe(4 + 1);
  });
});

describe("#387 countersChanged spent vs removed", () => {
  const buffOne = spellDef("buffOne", {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "buff", target: { bound: "unit" } },
    ],
  });
  const strip = spellDef("strip", {
    kind: "removeCounter",
    target: { type: "unit", controller: "friendly" },
    counter: "buff",
    amount: 1,
  });
  const spender = watcherDef("spender", {
    id: "spend",
    kind: "activated",
    cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
    effect: { kind: "exhaust", target: "self" },
  });
  const watcher = watcherDef("spentWatcher", {
    id: "onSpent",
    kind: "triggered",
    trigger: { event: "countersChanged", counter: "buff", counterChange: "spent" },
    effect: { kind: "draw", amount: 1 },
  });
  const defs = defsOf(watcher, buffOne, strip, spender, sergeant, gust);

  it("triggers on a spent buff, not when a buff is removed by an effect", () => {
    const game = makeGame(
      {
        p1: {
          base: [watcher.id, spender.id, sergeant.id],
          hand: [buffOne.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [spenderId] = namedIn(game, "p1", "base", spender.id);
    game.play(buffOne.id);
    drive(game, () => [unit!]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: spenderId!,
      abilityId: "spend",
    });
    drive(game, () => [unit!]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not trigger when a buff is removed by an effect", () => {
    const game = makeGame(
      {
        p1: {
          base: [watcher.id, sergeant.id],
          hand: [buffOne.id, strip.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(buffOne.id);
    drive(game, () => [unit!]);
    game.play(strip.id);
    drive(game);
    expect(game.state.cards[unit!]!.counters).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});

describe("#387 Deathknell condition read in the death look-back", () => {
  const pump = spellDef("pump", {
    kind: "giveMight",
    target: { type: "unit", controller: "friendly" },
    amount: 3,
    duration: "thisTurn",
  });
  const curse = spellDef("curse", {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
      { kind: "kill", target: { bound: "u" } },
    ],
  });
  const hero = {
    ...free("Unsung Hero"),
    id: "dkHero",
    name: "dkHero",
    keywords: [
      {
        id: "deathknell" as const,
        ability: {
          id: "dkMighty",
          kind: "triggered" as const,
          trigger: {
            event: "unitKilled" as const,
            filter: { self: true },
            condition: { kind: "source" as const, filter: { mighty: true } },
          },
          effect: { kind: "draw" as const, amount: 2 },
        },
      },
    ],
  };
  const defs = defsOf(hero, pump, curse, gust);

  it("draws only when the unit was Mighty as it left the board", () => {
    const weak = makeGame(
      {
        p1: { base: [hero.id], hand: [curse.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [weakId] = namedIn(weak, "p1", "base", hero.id);
    weak.play(curse.id);
    if (weak.state.pendingDecision) weak.decide([weakId!]);
    resolveAll(weak);
    expect(namedIn(weak, "p1", "hand", gust.id)).toHaveLength(0);

    const mighty = makeGame(
      {
        p1: {
          base: [hero.id],
          hand: [pump.id, curse.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [strongId] = namedIn(mighty, "p1", "base", hero.id);
    mighty.play(pump.id);
    resolveAll(mighty);
    expect(getMight(mighty.state, mighty.defs, strongId!, providers)).toBe(5);
    mighty.play(curse.id);
    if (mighty.state.pendingDecision) mighty.decide([strongId!]);
    resolveAll(mighty);
    expect(namedIn(mighty, "p1", "hand", gust.id)).toHaveLength(2);
  });
});
