import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  hashState,
  legalIntents,
  prospectiveCost,
  replay,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { INCINERATE } from "@/lib/sim/scripts/cards/incinerate";
import { RAGING_FIREBRAND } from "@/lib/sim/scripts/cards/raging-firebrand";
import { RAVENBORN_TOME } from "@/lib/sim/scripts/cards/ravenborn-tome";
import { scenario } from "./harness";

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const firebrand = free("Raging Firebrand");
const tome = free("Ravenborn Tome");
const incinerate = free("Incinerate");
const costSixSpell: CardDefinition = {
  id: "cost-six-spell",
  name: "Cost Six Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 6,
  powerCost: [],
  tags: [],
  effect: { kind: "draw", amount: 1 },
};
const costThreeUnit: CardDefinition = {
  id: "cost-three-unit",
  name: "Cost Three Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 3,
  powerCost: [],
  might: 2,
  tags: [],
};
const bigUnit: CardDefinition = {
  id: "big-unit",
  name: "Big Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 20,
  tags: [],
};
const reactionBolt: CardDefinition = {
  id: "reaction-bolt",
  name: "Reaction Bolt",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 2 },
    ],
  },
};

const scripts = [...BASIC_RUNE_SCRIPTS, RAGING_FIREBRAND, RAVENBORN_TOME, INCINERATE];
const defs: CardDefinitionMap = Object.fromEntries(
  [firebrand, tome, incinerate, costSixSpell, costThreeUnit, bigUnit, reactionBolt].map((card) => [
    card.id,
    card,
  ]),
);

type Game = ReturnType<typeof scenario>;

const idsOf = (game: Game, seat: "p1" | "p2", zone: "hand" | "base" | "trash") =>
  game.state.players[seat][zone];
const named = (game: Game, seat: "p1" | "p2", zone: "hand" | "base" | "trash", defId: string) =>
  idsOf(game, seat, zone).filter((id) => game.state.cards[id]!.defId === defId);
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;

function resolveAll(game: Game) {
  for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

function placeAtBattlefield(game: Game, seat: "p1" | "p2", id: CardInstanceId) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((card) => card !== id);
      draft.players[side].hand = draft.players[side].hand.filter((card) => card !== id);
    }
    const field = draft.battlefields[0]!;
    field.units.push(id);
    field.controller = seat;
  });
}

describe("delayed passive once (#353): registry and rules support", () => {
  it("registers both cards and marks them Trainer-ready", () => {
    for (const card of [RAGING_FIREBRAND, RAVENBORN_TOME]) {
      expect(Object.hasOwn(CARD_SCRIPTS, card.name), card.name).toBe(true);
      expect(hasRulesScript(card.name), card.name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(card.name)!), card.name).toBe(true);
    }
  });
});

describe("Raging Firebrand: When you play me, the next spell you play this turn costs [5] less", () => {
  function armedGame() {
    const game = scenario(
      { p1: { hand: [firebrand.id, costThreeUnit.id, costSixSpell.id, costSixSpell.id] } },
      defs,
      scripts,
    );
    game.play(firebrand.id);
    resolveAll(game);
    expect(game.state.delayed).toHaveLength(1);
    expect(game.state.delayed[0]).toMatchObject({
      once: true,
      onceFilter: { type: "spell" },
      controller: "p1",
    });
    return game;
  }

  it("does not consume the window when a unit is played", () => {
    const game = armedGame();
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    game.play(costThreeUnit.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.delayed).toHaveLength(1);
  });

  it("discounts the next spell by [5], removes the window as it is played, and leaves the following spell full price", () => {
    const game = armedGame();
    const [spell] = named(game, "p1", "hand", costSixSpell.id);
    // With no Energy the [6] spell is not playable before the discount.
    expect(
      prospectiveCost(game.state, "p1", spell!, defs[costSixSpell.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(1);

    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    game.play(costSixSpell.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.delayed).toEqual([]);
    resolveAll(game);

    const next = named(game, "p1", "hand", costSixSpell.id)[0]!;
    expect(
      prospectiveCost(game.state, "p1", next, defs[costSixSpell.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(6);
  });

  it("expires at end of turn when no spell is played", () => {
    const game = armedGame();
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.delayed).toEqual([]);
  });
});

describe("Ravenborn Tome: :rb_exhaust:: The next spell you play this turn deals 1 Bonus Damage", () => {
  function armedGame() {
    const game = scenario(
      {
        p1: { base: [tome.id], hand: [incinerate.id, incinerate.id] },
        p2: { base: [bigUnit.id] },
      },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", tome.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "nextSpellBonus",
    });
    game.passBoth();
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(game.state.delayed).toHaveLength(1);
    const [enemy] = named(game, "p2", "base", bigUnit.id);
    placeAtBattlefield(game, "p2", enemy!);
    return { game, enemy: enemy! };
  }

  it("gives the next spell 1 Bonus Damage, then expires", () => {
    const { game, enemy } = armedGame();
    game.play(incinerate.id);
    expect(game.state.delayed).toEqual([]);
    resolveAll(game);
    expect(damageOf(game, enemy)).toBe(3); // 2 + 1

    game.play(incinerate.id);
    resolveAll(game);
    expect(damageOf(game, enemy)).toBe(5); // +2, no Bonus Damage
  });

  it("applies only to the first spell even when a second is played before it resolves", () => {
    const game = scenario(
      {
        p1: { base: [tome.id], hand: [reactionBolt.id, reactionBolt.id] },
        p2: { base: [bigUnit.id] },
      },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", tome.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "nextSpellBonus",
    });
    game.passBoth();
    const [enemy] = named(game, "p2", "base", bigUnit.id);
    placeAtBattlefield(game, "p2", enemy!);

    game.play(reactionBolt.id);
    expect(game.state.delayed).toEqual([]);
    game.play(reactionBolt.id);
    resolveAll(game);
    expect(damageOf(game, enemy!)).toBe(5); // 3 + 2, only the first spell got +1
    expect(game.state.effects).toEqual([]);
  });

  it("expires at end of turn when no spell is played", () => {
    const { game } = armedGame();
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.delayed).toEqual([]);
  });
});

describe("concurrent copies and effects", () => {
  it("two Raging Firebrands both discount the same next spell and are both spent", () => {
    const game = scenario(
      { p1: { hand: [firebrand.id, firebrand.id, costSixSpell.id, costSixSpell.id] } },
      defs,
      scripts,
    );
    game.play(firebrand.id);
    resolveAll(game);
    game.play(firebrand.id);
    resolveAll(game);
    expect(game.state.delayed).toHaveLength(2);

    game.play(costSixSpell.id);
    expect(game.state.delayed).toEqual([]);
    resolveAll(game);

    const [next] = named(game, "p1", "hand", costSixSpell.id);
    expect(
      prospectiveCost(game.state, "p1", next!, defs[costSixSpell.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(6);
  });

  it("two Ravenborn Tomes both add Bonus Damage to the same next spell", () => {
    const game = scenario(
      {
        p1: { base: [tome.id, tome.id], hand: [incinerate.id, incinerate.id] },
        p2: { base: [bigUnit.id] },
      },
      defs,
      scripts,
    );
    const gears = named(game, "p1", "base", tome.id);
    for (const gear of gears) {
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: gear,
        abilityId: "nextSpellBonus",
      });
      game.passBoth();
    }
    expect(game.state.delayed).toHaveLength(2);
    const [enemy] = named(game, "p2", "base", bigUnit.id);
    placeAtBattlefield(game, "p2", enemy!);

    game.play(incinerate.id);
    expect(game.state.delayed).toEqual([]);
    resolveAll(game);
    expect(damageOf(game, enemy!)).toBe(4); // 2 + 2
  });

  it("a cost discount and Bonus Damage both apply to the next spell only", () => {
    const game = scenario(
      {
        p1: {
          base: [tome.id],
          hand: [firebrand.id, costSixSpell.id, costSixSpell.id],
        },
        p2: { base: [bigUnit.id] },
      },
      defs,
      scripts,
    );
    game.play(firebrand.id);
    resolveAll(game);
    const [gear] = named(game, "p1", "base", tome.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "nextSpellBonus",
    });
    game.passBoth();
    expect(game.state.delayed).toHaveLength(2);
    const [spell] = named(game, "p1", "hand", costSixSpell.id);
    expect(
      prospectiveCost(game.state, "p1", spell!, defs[costSixSpell.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(1);
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    game.play(costSixSpell.id);
    expect(game.state.delayed).toEqual([]);
    expect(game.state.runePools.p1.energy).toBe(0);
  });
});

describe("deterministic replay", () => {
  it("replays a match using the new cards to the same final hash", () => {
    const replayDefs: CardDefinitionMap = {
      ...DECK_DEFS,
      ...defs,
    };
    const deck = {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [
        ...Array(4).fill(firebrand.id),
        ...Array(3).fill(tome.id),
        ...Array(3).fill(incinerate.id),
      ],
      runeDeck: Array(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    };
    const config = { seed: 23, mode: "duel" as const, players: { p1: deck, p2: deck } };
    let state = createGame(config, replayDefs);
    const log: IntentInput[] = [];
    let played = false;
    for (let step = 0; step < 300 && !played; step += 1) {
      const seat = SEATS.find((candidate) =>
        legalIntents(state, candidate, replayDefs).some((intent) => intent.type !== "concede"),
      )!;
      const options = legalIntents(state, seat, replayDefs).filter(
        (intent) => intent.type !== "concede",
      );
      const pick =
        options.find((intent) => intent.type === "mulligan") ??
        options.find((intent) => intent.type === "startGame") ??
        options.find((intent) => intent.type === "decide") ??
        options.find((intent) => intent.type === "playCard") ??
        options.find((intent) => intent.type === "activateRune" && intent.ability === "exhaust") ??
        options.find((intent) => intent.type === "endTurn");
      if (!pick) break;
      log.push(pick);
      state = applyIntent(state, pick, replayDefs).state;
      if (pick.type === "playCard") played = true;
    }
    expect(played).toBe(true);
    const once = replay(config, log, replayDefs);
    const twice = replay(config, log, replayDefs);
    expect(hashState(once.state)).toBe(hashState(state));
    expect(hashState(twice.state)).toBe(hashState(once.state));
  });
});
