import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  legalIntents,
  moveCard,
  prospectiveCost,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { autoPay } from "@/lib/sim/client";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const tomb = def("Sandswept Tomb");
const ride = def("Ride The Wind");
const chaosRune = def("Chaos Rune");

const unit: CardDefinition = {
  id: "tomb-unit",
  name: "Tomb Unit",
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const anyUnitSpell: CardDefinition = {
  id: "any-unit-spell",
  name: "Any Unit Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 1,
  powerCost: ["chaos"],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [{ kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" }],
  },
};

const enemySpell: CardDefinition = {
  id: "enemy-spell",
  name: "Enemy Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
    ],
  },
};

const defs = defsOf(tomb, unit, anyUnitSpell, enemySpell, ride, chaosRune);

const twoUnitSpell: CardDefinition = {
  id: "two-unit-spell",
  name: "Two Unit Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 2,
  powerCost: ["chaos"],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 2 },
        bind: "targets",
      },
    ],
  },
};

const allDefs = defsOf(tomb, unit, anyUnitSpell, enemySpell, ride, chaosRune, twoUnitSpell);

function stage(options: { enemyHere?: boolean } = {}) {
  const enemyHere = options.enemyHere ?? true;
  const game = makeGame(
    {
      p1: { hand: [anyUnitSpell.id, enemySpell.id], base: [unit.id, unit.id] },
      p2: { hand: [anyUnitSpell.id], base: [unit.id] },
    },
    defs,
  );
  becomeField(game, 0, "Sandswept Tomb", null);
  const [ally, allyBase] = namedIn(game, "p1", "base", unit.id);
  const [enemy] = namedIn(game, "p2", "base", unit.id);
  game.edit((draft) => {
    draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ally);
    if (enemyHere) {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.units.push(ally!, enemy!);
    } else {
      draft.battlefields[0]!.units.push(ally!);
    }
  });
  return { game, ally: ally!, allyBase: allyBase!, enemy: enemy! };
}

function pool(game: Game, seat: "p1" | "p2") {
  game.edit((draft) => {
    draft.runePools[seat].energy = 1;
    draft.runePools[seat].power.chaos = 1;
  });
}

function castOn(game: Game, target: CardInstanceId, seat: "p1" | "p2" = "p1") {
  game.play(anyUnitSpell.id, { seat });
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat });
  game.decide([target]);
  expect(game.state.pendingDecision).toBeNull();
  resolveAll(game);
}

describe("Sandswept Tomb: Each spell that chooses one or more units here that are friendly to it costs [A] less.", () => {
  it("is registered with a spell-only modifier for either player", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sandswept Tomb")).toBe(true);
    expect(CARD_SCRIPTS["Sandswept Tomb"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
        },
      ],
    });
  });

  it("discounts [A] when the spell chooses a friendly unit here", () => {
    const { game, ally } = stage();
    pool(game, "p1");
    castOn(game, ally);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(1);
  });

  it.each(["base", "enemy"] as const)(
    "charges full cost when the spell chooses a %s unit",
    (kind) => {
      const { game, allyBase, enemy } = stage();
      pool(game, "p1");
      castOn(game, kind === "base" ? allyBase : enemy);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
    },
  );

  it("also discounts the opponent's spell choosing their friendly unit here", () => {
    const { game, enemy } = stage();
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    pool(game, "p2");
    castOn(game, enemy, "p2");
    expect(game.state.runePools.p2.energy).toBe(0);
    expect(game.state.runePools.p2.power.chaos ?? 0).toBe(1);
  });

  it("rejects a spell with no legal target without spending", () => {
    const { game, enemy } = stage({ enemyHere: false });
    game.edit((draft) => {
      moveCard(draft, enemy, { zone: "trash", seat: "p2" });
    });
    pool(game, "p1");
    expect(rejectionOf(() => game.play(enemySpell.id)).code).toBe("no_legal_targets");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });

  function rideStage(options: { atTomb: boolean; other?: boolean; runes?: number }) {
    const game = makeGame(
      {
        p1: {
          hand: [ride.id],
          base: [unit.id, ...(options.other === true ? [unit.id] : [])],
          runes: Array<string>(options.runes ?? 2).fill(chaosRune.id),
        },
        p2: { base: [unit.id] },
      },
      allDefs,
    );
    becomeField(game, 0, "Sandswept Tomb", null);
    const allies = namedIn(game, "p1", "base", unit.id);
    if (options.atTomb) placeAt(game, 0, "p1", [allies[0]!]);
    return {
      game,
      allies,
      tombUnit: options.atTomb ? allies[0] : null,
      outside: options.atTomb && options.other ? allies[1]! : allies[0]!,
    };
  }

  const offer = (game: Game, cardId: CardInstanceId) =>
    legalIntents(game.state, "p1", game.defs).find(
      (intent): intent is Extract<IntentInput, { type: "playCard" }> =>
        intent.type === "playCard" && intent.cardId === cardId,
    );

  /** 355.4: Ride The Wind asks its destination before it is paid. */
  const chooseDestination = (game: Game) => {
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
    game.decide(game.state.pendingDecision!.options[0]);
  };

  const runesLeft = (game: Game) =>
    game.state.players.p1.base.filter((id) => game.state.cards[id]?.defId === chaosRune.id).length;
  const recycles = (payWith: Extract<IntentInput, { type: "playCard" }>["payWith"]) =>
    (payWith ?? []).some((pick) => "ability" in pick && pick.ability === "recycle");

  it("offered play and auto-pay do not recycle a rune the discount dispenses with", () => {
    const { game } = rideStage({ atTomb: true, runes: 2 });
    const [cardId] = namedIn(game, "p1", "hand", ride.id);
    const intent = offer(game, cardId!);
    expect(intent).toBeDefined();
    expect(recycles(intent!.payWith)).toBe(false);
    const cost = prospectiveCost(game.state, "p1", cardId!, ride, game.defs, {
      ...DEFAULT_RULES,
    });
    const picks = autoPay(game.state, "p1", cost!, game.defs, {
      cardDomains: ride.domains,
      keepFor: game.state.players.p1.hand.filter((id) => id !== cardId),
    });
    expect(picks).not.toBeNull();
    expect(cost).toEqual({ energy: 2, power: [] });
    expect(picks!.some((pick) => pick.ability === "recycle")).toBe(false);
    game.apply(intent!);
    chooseDestination(game);
    expect(runesLeft(game)).toBe(2);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("keeps the surplus rune ready when there is extra Power available", () => {
    const { game } = rideStage({ atTomb: true, runes: 3 });
    const [cardId] = namedIn(game, "p1", "hand", ride.id);
    const intent = offer(game, cardId!)!;
    expect(intent).toBeDefined();
    game.apply(intent);
    chooseDestination(game);
    expect(runesLeft(game)).toBe(3);
    const ready = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]?.defId === chaosRune.id && !game.state.cards[id]!.exhausted,
    );
    expect(ready).toHaveLength(1);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("pays the full cost, as before, when the chosen target is outside the Tomb", () => {
    const { game } = rideStage({ atTomb: false, runes: 2 });
    const [cardId] = namedIn(game, "p1", "hand", ride.id);
    const cost = prospectiveCost(game.state, "p1", cardId!, ride, game.defs, {
      ...DEFAULT_RULES,
    });
    expect(cost).toEqual({ energy: 2, power: ["chaos"] });
    const picks = autoPay(game.state, "p1", cost!, game.defs, {
      cardDomains: ride.domains,
      keepFor: game.state.players.p1.hand.filter((id) => id !== cardId),
    });
    expect(picks!.some((pick) => pick.ability === "recycle")).toBe(true);
    const intent = offer(game, cardId!)!;
    expect(intent).toBeDefined();
    expect(recycles(intent.payWith)).toBe(true);
    game.apply(intent);
    chooseDestination(game);
    expect(runesLeft(game)).toBe(1);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("completes the payment when the spell can pick the Tomb or another unit outside", () => {
    const inside = rideStage({ atTomb: true, other: true, runes: 2 });
    const [insideCard] = namedIn(inside.game, "p1", "hand", ride.id);
    const insideIntent = offer(inside.game, insideCard!)!;
    expect(recycles(insideIntent.payWith)).toBe(false);
    inside.game.apply(insideIntent);
    inside.game.decide([inside.tombUnit!]);
    chooseDestination(inside.game);
    expect(inside.game.state.chain.items.length).toBeGreaterThan(0);
    expect(runesLeft(inside.game)).toBe(2);
    expect(inside.game.state.runePools.p1.power.chaos ?? 0).toBe(0);

    const outside = rideStage({ atTomb: true, other: true, runes: 2 });
    const [outsideCard] = namedIn(outside.game, "p1", "hand", ride.id);
    const outsideIntent = offer(outside.game, outsideCard!)!;
    expect(recycles(outsideIntent.payWith)).toBe(false);
    outside.game.apply(outsideIntent);
    outside.game.decide([outside.outside]);
    chooseDestination(outside.game);
    expect(outside.game.state.chain.items.length).toBeGreaterThan(0);
    expect(runesLeft(outside.game)).toBe(1);
    expect(outside.game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("applies the discount to a two-target spell only when one of them is here and friendly", () => {
    const inside = makeGame(
      {
        p1: {
          hand: [twoUnitSpell.id],
          base: [unit.id, unit.id],
          runes: [chaosRune.id, chaosRune.id],
        },
        p2: { base: [unit.id] },
      },
      allDefs,
    );
    becomeField(inside, 0, "Sandswept Tomb", null);
    const [first] = namedIn(inside, "p1", "base", unit.id);
    placeAt(inside, 0, "p1", [first!]);
    const [insideCard] = namedIn(inside, "p1", "hand", twoUnitSpell.id);
    expect(
      prospectiveCost(inside.state, "p1", insideCard!, twoUnitSpell, inside.defs, DEFAULT_RULES),
    ).toEqual({ energy: 2, power: [] });
    const insideIntent = offer(inside, insideCard!)!;
    expect(insideIntent).toBeDefined();
    expect(recycles(insideIntent.payWith)).toBe(false);
    inside.apply(insideIntent);
    resolveAll(inside);
    expect(runesLeft(inside)).toBe(2);

    const outside = makeGame(
      {
        p1: {
          hand: [twoUnitSpell.id],
          base: [unit.id, unit.id],
          runes: [chaosRune.id, chaosRune.id],
        },
        p2: { base: [unit.id] },
      },
      allDefs,
    );
    becomeField(outside, 0, "Sandswept Tomb", null);
    const [outsideCard] = namedIn(outside, "p1", "hand", twoUnitSpell.id);
    expect(
      prospectiveCost(outside.state, "p1", outsideCard!, twoUnitSpell, outside.defs, DEFAULT_RULES),
    ).toEqual({ energy: 2, power: ["chaos"] });
    const outsideIntent = offer(outside, outsideCard!)!;
    expect(outsideIntent).toBeDefined();
    expect(recycles(outsideIntent.payWith)).toBe(true);
    outside.apply(outsideIntent);
    resolveAll(outside);
    expect(runesLeft(outside)).toBe(1);
  });
});
