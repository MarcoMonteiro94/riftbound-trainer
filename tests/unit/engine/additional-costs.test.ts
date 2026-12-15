import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  additionalCostEffects,
  assertConservation,
  DEFAULT_RULES,
  hashState,
  IllegalIntentError,
  legalIntents,
  moveCard,
  totalCost,
  type CardDefinition,
  type CardInstanceId,
  type CardDefinitionMap,
  type ContinuousEffect,
  type IntentInput,
  type Step,
} from "@/lib/sim/engine";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { ATAKHAN } from "@/lib/sim/scripts/cards/atakhan";
import { BRAZEN_BUCCANEER } from "@/lib/sim/scripts/cards/brazen-buccaneer";
import { CALL_TO_GLORY } from "@/lib/sim/scripts/cards/call-to-glory";
import { CONSCRIPTION } from "@/lib/sim/scripts/cards/conscription";
import { RUTHLESS_STRIKE } from "@/lib/sim/scripts/cards/ruthless-strike";
import { SACRIFICE } from "@/lib/sim/scripts/cards/sacrifice";
import { scenario } from "../scripts/harness";

const catalog = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});

const rune = catalog("Order Rune");
const brazen = catalog("Brazen Buccaneer");
const call = catalog("Call to Glory");
const conscription = catalog("Conscription");
const strike = catalog("Ruthless Strike");
const sacrifice = catalog("Sacrifice");
const atakhan = catalog("Atakhan");

const unit = (id: string, might: number, extra: Partial<CardDefinition> = {}): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

const filler = unit("filler", 1);
const victim = unit("victim", 2, { energyCost: 2, powerCost: ["fury"] });
const weak = unit("weak", 2);
const strong = unit("strong", 5);
const big = unit("big", 5);
const small = unit("small", 2);
const dummy = unit("dummy", 10);
const drawUnit = unit("draw-unit", 1);

const scripts = [
  ...BASIC_RUNE_SCRIPTS,
  BRAZEN_BUCCANEER,
  CALL_TO_GLORY,
  CONSCRIPTION,
  RUTHLESS_STRIKE,
  SACRIFICE,
  ATAKHAN,
];

const DEFS: CardDefinitionMap = {
  ...Object.fromEntries(
    [
      rune,
      brazen,
      call,
      conscription,
      strike,
      sacrifice,
      atakhan,
      filler,
      victim,
      weak,
      strong,
      big,
      small,
      dummy,
      drawUnit,
    ].map((card) => [card.id, card]),
  ),
};

type Game = ReturnType<typeof scenario>;

function makeGame(setup: Parameters<typeof scenario>[0], extraScripts: readonly unknown[] = []) {
  return scenario(setup, DEFS, [...scripts, ...extraScripts]);
}

function setPool(game: Game, energy: number, power: Partial<Record<string, number>> = {}) {
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
    for (const [domain, amount] of Object.entries(power)) {
      draft.runePools.p1.power[domain as keyof typeof draft.runePools.p1.power] = amount ?? 0;
    }
  });
}

function setXp(game: Game, xp: number) {
  game.edit((draft) => {
    draft.players.p1.xp = xp;
  });
}

function atBattlefield(game: Game, cardId: CardInstanceId, index = 0) {
  game.edit((draft) => {
    moveCard(draft, cardId, { zone: "battlefield", battlefield: index, slot: "units" });
  });
}

function answer(game: Game, value: unknown) {
  const decision = game.state.pendingDecision;
  if (decision === null) throw new Error("There is no pending decision");
  const key = (candidate: unknown) =>
    JSON.stringify(Array.isArray(candidate) ? [...candidate].sort() : candidate);
  const offer = legalIntents(game.state, decision.seat, game.defs).find(
    (intent): intent is Extract<IntentInput, { type: "decide" }> =>
      intent.type === "decide" && key(intent.answer) === key(value),
  );
  if (!offer) throw new Error(`No legal answer ${JSON.stringify(value)}`);
  return game.apply(offer);
}

function resolveAll(game: Game) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 30; guard += 1) {
    if (game.state.pendingDecision !== null) throw new Error("Unexpected pending decision");
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

function playCardId(game: Game, cardId: CardInstanceId) {
  return game.apply({ type: "playCard", seat: "p1", cardId });
}

function idsWithDef(game: Game, seat: "p1" | "p2", zone: "base" | "hand" | "trash", defId: string) {
  const zones = game.state.players[seat];
  const list = zone === "base" ? zones.base : zone === "hand" ? zones.hand : zones.trash;
  return list.filter((cardId) => game.state.cards[cardId]?.defId === defId);
}

describe("printed additional costs (E1)", () => {
  it("charges a mandatory Energy additional cost at 356.2 and rejects when it cannot be paid", () => {
    const taxed = unit("taxed", 1, {
      energyCost: 1,
      additionalCosts: [{ id: "toll", cost: { energy: 2 } }],
    });
    const defs = { ...DEFS, taxed };
    const script = {
      name: "taxed",
      abilities: [],
      additionalCosts: taxed.additionalCosts,
    };
    const game = scenario({ p1: { hand: ["taxed"] } }, defs, [...scripts, script]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(() => playCardId(game, game.state.players.p1.hand[0]!)).toThrow(IllegalIntentError);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(2);

    const paid = scenario({ p1: { hand: ["taxed"] } }, defs, [...scripts, script]);
    paid.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    playCardId(paid, paid.state.players.p1.hand[0]!);
    expect(paid.state.runePools.p1.energy).toBe(0);
    expect(idsWithDef(paid, "p1", "base", "taxed")).toHaveLength(1);
    assertConservation(paid.state);
  });

  it("applies mandatory additional costs before increases and Deflect (356.2 < 356.3 < 809.1.c)", () => {
    const spell = unit("spell", 0, {
      type: "spell",
      energyCost: 2,
      domains: ["fury"],
      additionalCosts: [{ id: "toll", cost: { energy: 1 } }],
    });
    const enemy = unit("enemy", 2, { keywords: [{ id: "deflect" }] });
    const increase: ContinuousEffect = {
      id: "increase",
      timestamp: 0,
      sourceId: "tax" as CardInstanceId,
      target: "p1",
      layer: null,
      duration: "thisTurn",
      op: { kind: "modifyCost", increase: { energy: 1 } },
    };
    const game = scenario(
      { p1: { hand: ["spell"] }, p2: { base: ["enemy"] } },
      { ...DEFS, spell, enemy },
      [],
    );
    const cardId = game.state.players.p1.hand[0]!;
    const enemyId = game.state.players.p2.base[0]!;
    const item = {
      id: "ch-test" as never,
      kind: "card" as const,
      controller: "p1" as const,
      status: "pending" as const,
      sourceId: cardId,
      payload: { type: "playSpell" },
      frame: {
        source: cardId,
        controller: "p1" as const,
        bindings: {},
        targets: { t: [enemyId] },
        modes: [],
      },
    };
    const cost = totalCost(
      game.state,
      item,
      { baseCost: { energy: 2, power: [] } },
      [...additionalCostEffects(game.state, item, game.defs), increase],
      { defs: game.defs },
    );
    const kinds = cost.modifiers.map((modifier) => modifier.kind);
    expect(kinds.indexOf("additional")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("additional")).toBeLessThan(kinds.indexOf("increase"));
    expect(kinds.indexOf("additional")).toBeLessThan(kinds.indexOf("deflect"));
    expect(cost).toMatchObject({ energy: 4, power: ["A"] });
  });

  it("Brazen Buccaneer: optional discard reduces the cost by 2 only when paid", () => {
    const paid = makeGame({ p1: { hand: ["brazen-buccaneer", "filler"] } });
    setPool(paid, 6);
    paid.play("brazen-buccaneer");
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(paid, true);
    expect(paid.state.pendingDecision).toBeNull();
    expect(paid.state.runePools.p1.energy).toBe(2);
    expect(idsWithDef(paid, "p1", "base", "brazen-buccaneer")).toHaveLength(1);
    expect(idsWithDef(paid, "p1", "trash", "filler")).toHaveLength(1);
    assertConservation(paid.state);

    const unpaid = makeGame({ p1: { hand: ["brazen-buccaneer", "filler"] } });
    setPool(unpaid, 6);
    unpaid.play("brazen-buccaneer");
    answer(unpaid, false);
    expect(unpaid.state.runePools.p1.energy).toBe(0);
    expect(idsWithDef(unpaid, "p1", "trash", "filler")).toHaveLength(0);
    expect(idsWithDef(unpaid, "p1", "hand", "filler")).toHaveLength(1);
    assertConservation(unpaid.state);
  });

  it("does not offer an optional additional cost that cannot be paid", () => {
    const game = makeGame({ p1: { hand: ["brazen-buccaneer"] } });
    setPool(game, 6);
    game.play("brazen-buccaneer");
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(idsWithDef(game, "p1", "base", "brazen-buccaneer")).toHaveLength(1);
  });

  it("Call to Glory: spending a buff as an additional cost ignores the spell's cost", () => {
    const buffed = makeGame({ p1: { base: ["draw-unit"], hand: ["call-to-glory"] } });
    const unitId = buffed.state.players.p1.base[0]!;
    buffed.edit((draft) => {
      draft.cards[unitId]!.counters = { buff: 1 };
    });
    setPool(buffed, 3);
    buffed.play("call-to-glory");
    expect(buffed.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(buffed, true);
    resolveAll(buffed);
    expect(buffed.state.runePools.p1.energy).toBe(3);
    expect(buffed.state.cards[unitId]!.counters).toBeUndefined();

    const plain = makeGame({ p1: { base: ["draw-unit"], hand: ["call-to-glory"] } });
    const plainUnit = plain.state.players.p1.base[0]!;
    plain.edit((draft) => {
      draft.cards[plainUnit]!.counters = { buff: 1 };
    });
    setPool(plain, 3);
    plain.play("call-to-glory");
    answer(plain, false);
    resolveAll(plain);
    expect(plain.state.runePools.p1.energy).toBe(0);
    expect(plain.state.cards[plainUnit]!.counters).toEqual({ buff: 1 });
  });

  it("does not offer spending a buff when no friendly unit has one", () => {
    const game = makeGame({ p1: { base: ["draw-unit"], hand: ["call-to-glory"] } });
    setPool(game, 3);
    game.play("call-to-glory");
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("Conscription: spending 5 XP widens the target choice and is reported by paidAdditional", () => {
    const weakAtBf = (game: Game, idName: string) => {
      const cardId = idsWithDef(game, "p2", "base", idName)[0]!;
      atBattlefield(game, cardId);
      return cardId;
    };
    const paid = makeGame({ p1: { hand: ["conscription"] }, p2: { base: ["weak", "strong"] } });
    const weakId = weakAtBf(paid, "weak");
    const strongId = weakAtBf(paid, "strong");
    setPool(paid, 5, { chaos: 2 });
    setXp(paid, 5);
    paid.play("conscription");
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(paid, true);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(paid.state.pendingDecision!.options as string[])].sort()).toEqual(
      [strongId, weakId].sort(),
    );
    answer(paid, [strongId]);
    resolveAll(paid);
    expect(paid.state.cards[strongId]!.controller).toBe("p1");
    expect(paid.state.cards[strongId]!.exhausted).toBe(true);
    expect(paid.state.players.p1.base).toContain(strongId);
    expect(paid.state.runePools.p1.energy).toBe(0);
    expect(paid.state.runePools.p1.power.chaos).toBe(0);
    expect(paid.state.players.p1.xp).toBe(0);
    assertConservation(paid.state);

    const unpaid = makeGame({
      p1: { hand: ["conscription"] },
      p2: { base: ["weak", "weak", "strong"] },
    });
    const unpaidIds = unpaid.state.players.p2.base;
    const [unpaidWeakId, secondWeakId] = unpaidIds;
    const strongId2 = unpaidIds[2]!;
    for (const cardId of [unpaidWeakId!, secondWeakId!, strongId2]) atBattlefield(unpaid, cardId);
    setPool(unpaid, 5, { chaos: 2 });
    setXp(unpaid, 5);
    unpaid.play("conscription");
    answer(unpaid, false);
    expect(unpaid.state.players.p1.xp).toBe(5);
    expect(unpaid.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(unpaid.state.pendingDecision!.options as string[])].sort()).toEqual(
      [unpaidWeakId!, secondWeakId!].sort(),
    );
    expect(unpaid.state.pendingDecision!.options).not.toContain(strongId2);
    answer(unpaid, [unpaidWeakId]);
    resolveAll(unpaid);
    expect(unpaid.state.cards[unpaidWeakId!]!.controller).toBe("p1");
    expect(unpaid.state.cards[strongId2]!.controller).toBe("p2");
    assertConservation(unpaid.state);
  });

  it("Conscription: the XP cost is not offered with fewer than 5 XP", () => {
    const game = makeGame({ p1: { hand: ["conscription"] }, p2: { base: ["weak", "strong"] } });
    const weakId = idsWithDef(game, "p2", "base", "weak")[0]!;
    const strongId = idsWithDef(game, "p2", "base", "strong")[0]!;
    atBattlefield(game, weakId);
    atBattlefield(game, strongId);
    setPool(game, 5, { chaos: 2 });
    setXp(game, 4);
    game.play("conscription");
    resolveAll(game);
    expect(game.state.cards[weakId]!.controller).toBe("p1");
    expect(game.state.cards[strongId]!.controller).toBe("p2");
    expect(game.state.players.p1.xp).toBe(4);
  });

  it("Ruthless Strike: optional discard changes the damage from 3 to 5", () => {
    const paid = makeGame({ p1: { hand: ["ruthless-strike", "filler"] }, p2: { base: ["dummy"] } });
    const dummyId = paid.state.players.p2.base[0]!;
    atBattlefield(paid, dummyId);
    setPool(paid, 3);
    paid.play("ruthless-strike");
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(paid, true);
    resolveAll(paid);
    expect(paid.state.cards[dummyId]!.damage).toBe(5);
    expect(idsWithDef(paid, "p1", "trash", "filler")).toHaveLength(1);
    expect(paid.state.runePools.p1.energy).toBe(0);
    assertConservation(paid.state);

    const unpaid = makeGame({
      p1: { hand: ["ruthless-strike", "filler"] },
      p2: { base: ["dummy"] },
    });
    const dummyId2 = unpaid.state.players.p2.base[0]!;
    atBattlefield(unpaid, dummyId2);
    setPool(unpaid, 3);
    unpaid.play("ruthless-strike");
    answer(unpaid, false);
    resolveAll(unpaid);
    expect(unpaid.state.cards[dummyId2]!.damage).toBe(3);
    expect(idsWithDef(unpaid, "p1", "trash", "filler")).toHaveLength(0);
  });

  it("Sacrifice: mandatory kill of a Mighty friendly unit is illegal without one", () => {
    const game = makeGame({ p1: { base: ["small"], hand: ["sacrifice"] } });
    setPool(game, 1);
    expect(() => game.play("sacrifice")).toThrow(IllegalIntentError);
    expect(idsWithDef(game, "p1", "hand", "sacrifice")).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(idsWithDef(game, "p1", "base", "small")).toHaveLength(1);
  });

  it("Sacrifice: kills the Mighty unit, draws 2 and channels 1 rune exhausted", () => {
    const game = makeGame({
      p1: { base: ["big", "small"], hand: ["sacrifice"], mainDeck: ["filler", "filler"] },
    });
    const bigId = idsWithDef(game, "p1", "base", "big")[0]!;
    game.edit((draft) => {
      draft.players.p1.runeDeck = [];
    });
    setPool(game, 1);
    game.play("sacrifice");
    resolveAll(game);
    expect(idsWithDef(game, "p1", "base", "small")).toHaveLength(1);
    expect(game.state.cards[bigId]).toBeUndefined();
    expect(idsWithDef(game, "p1", "trash", "big")).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(2);
    expect(game.state.runePools.p1.energy).toBe(0);
    assertConservation(game.state);
  });

  it("Atakhan: killing a 2-Energy 1-Power unit reduces its cost to {8, [order][order]}", () => {
    const paid = makeGame({ p1: { hand: ["atakhan"], base: ["victim"] } });
    setPool(paid, 10, { order: 3 });
    paid.play("atakhan");
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(paid, true);
    resolveAll(paid);
    expect(paid.state.runePools.p1.energy).toBe(2);
    expect(paid.state.runePools.p1.power.order).toBe(1);
    expect(idsWithDef(paid, "p1", "base", "atakhan")).toHaveLength(1);
    expect(idsWithDef(paid, "p1", "trash", "victim")).toHaveLength(1);
    assertConservation(paid.state);

    const unpaid = makeGame({ p1: { hand: ["atakhan"], base: ["victim"] } });
    setPool(unpaid, 10, { order: 3 });
    unpaid.play("atakhan");
    answer(unpaid, false);
    resolveAll(unpaid);
    expect(unpaid.state.runePools.p1.energy).toBe(0);
    expect(unpaid.state.runePools.p1.power.order).toBe(0);
    expect(idsWithDef(unpaid, "p1", "base", "victim")).toHaveLength(1);
    expect(idsWithDef(unpaid, "p1", "base", "atakhan")).toHaveLength(1);
    assertConservation(unpaid.state);
  });

  it("Atakhan: offers only the units whose printed cost makes the total payable", () => {
    const freeUnit = unit("free-unit", 1);
    const defs = { ...DEFS, [freeUnit.id]: freeUnit };
    const game = scenario({ p1: { hand: ["atakhan"], base: ["victim", "free-unit"] } }, defs, [
      ...scripts,
      {
        name: "atakhan",
        abilities: [],
        keywords: [{ id: "ganking" }],
        additionalCosts: ATAKHAN.additionalCosts,
      },
    ]);
    setPool(game, 8, { order: 2 });
    game.play("atakhan");
    // Only the victim makes the total payable: the free unit is not offered,
    // so the sole legal choice is taken without a decision.
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order).toBe(0);
    expect(idsWithDef(game, "p1", "base", "atakhan")).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Atakhan: does not offer the kill when there is no friendly unit", () => {
    const game = makeGame({ p1: { hand: ["atakhan"] } });
    setPool(game, 10, { order: 3 });
    game.play("atakhan");
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order).toBe(0);
  });

  it("registers paidAdditional and its bindings on the Chain Item and Play Effect", () => {
    const watcher = unit("watcher", 2);
    const defs = { ...DEFS, watcher };
    const script = {
      name: "watcher",
      abilities: [
        {
          id: "onPlay",
          kind: "triggered",
          trigger: {
            event: "cardPlayed",
            filter: { self: true },
            condition: { kind: "paidAdditional", id: "discard" },
          },
          effect: { kind: "draw", amount: 1 } as Step,
        },
      ],
      additionalCosts: [
        {
          id: "discard",
          optional: true as const,
          cost: { discard: { count: 1 } },
          bind: "paidCard",
        },
      ],
    };
    const game = scenario(
      { p1: { hand: ["watcher", "filler"], mainDeck: ["filler", "filler"] } },
      defs,
      [...scripts, script],
    );
    game.play("watcher");
    answer(game, true);
    expect(game.state.pendingDecision).toBeNull();
    // The unit resolves immediately; the discarded card left the hand and the
    // Play Effect waits on the chain to draw one.
    expect(game.state.players.p1.hand).toHaveLength(0);
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(idsWithDef(game, "p1", "trash", "filler")).toHaveLength(1);

    const unpaid = scenario(
      { p1: { hand: ["watcher", "filler"], mainDeck: ["filler", "filler"] } },
      defs,
      [...scripts, script],
    );
    unpaid.play("watcher");
    answer(unpaid, false);
    resolveAll(unpaid);
    expect(unpaid.state.players.p1.hand).toHaveLength(1);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: ["atakhan"], base: ["victim"] } });
      setPool(game, 10, { order: 3 });
      game.play("atakhan");
      answer(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("pays exhaust, recycle, return-to-hand and kill on units, gears and legends", () => {
    const gear = unit("gear", 0, { type: "gear", tags: ["ReturnGear"] });
    const gear2 = unit("gear2", 0, { type: "gear", tags: ["KillGear"] });
    const legend = unit("legend", 0, { type: "legend" });
    const exhaustCard = unit("exhaust-card", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "exhaust",
          cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
        },
      ],
    });
    const legendExhaust = unit("legend-exhaust", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "exhaustLegend",
          cost: { exhaust: { filter: { type: "legend", controller: "friendly" } } },
        },
      ],
    });
    const recycleCard = unit("recycle-card", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "recycle",
          cost: { recycle: { filter: { type: "unit", controller: "friendly" } } },
        },
      ],
    });
    const returnCard = unit("return-card", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "return",
          cost: {
            returnToHand: {
              filter: { type: "gear", controller: "friendly", tags: ["ReturnGear"] },
            },
          },
        },
      ],
    });
    const killGear = unit("kill-gear", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "kill",
          cost: { kill: { filter: { type: "gear", controller: "friendly", tags: ["KillGear"] } } },
        },
      ],
    });
    const defs = {
      ...DEFS,
      [gear.id]: gear,
      [gear2.id]: gear2,
      [legend.id]: legend,
      [exhaustCard.id]: exhaustCard,
      [legendExhaust.id]: legendExhaust,
      [recycleCard.id]: recycleCard,
      [returnCard.id]: returnCard,
      [killGear.id]: killGear,
    };
    const scriptsForCards = [
      ...scripts,
      ...[exhaustCard, legendExhaust, recycleCard, returnCard, killGear].map((card) => ({
        name: card.name,
        abilities: [],
        additionalCosts: card.additionalCosts,
      })),
    ];
    const game = scenario(
      {
        p1: {
          hand: ["exhaust-card", "legend-exhaust", "recycle-card", "return-card", "kill-gear"],
          base: ["draw-unit", "gear", "gear2"],
          legend: "legend",
          mainDeck: ["filler"],
        },
      },
      defs,
      scriptsForCards,
    );
    const unitId = idsWithDef(game, "p1", "base", "draw-unit")[0]!;
    const legendId = game.state.players.p1.legendZone[0]!;

    game.play("exhaust-card");
    resolveAll(game);
    expect(game.state.cards[unitId]!.exhausted).toBe(true);

    game.play("legend-exhaust");
    resolveAll(game);
    expect(game.state.cards[legendId]!.exhausted).toBe(true);

    game.play("recycle-card");
    resolveAll(game);
    expect(idsWithDef(game, "p1", "base", "draw-unit")).toHaveLength(0);
    expect(
      game.state.players.p1.mainDeck.some(
        (cardId) => game.state.cards[cardId]!.defId === "draw-unit",
      ),
    ).toBe(true);

    game.play("return-card");
    resolveAll(game);
    expect(idsWithDef(game, "p1", "base", "gear")).toHaveLength(0);
    expect(idsWithDef(game, "p1", "hand", "gear")).toHaveLength(1);

    game.play("kill-gear");
    resolveAll(game);
    expect(idsWithDef(game, "p1", "base", "gear2")).toHaveLength(0);
    expect(idsWithDef(game, "p1", "trash", "gear2")).toHaveLength(1);
    assertConservation(game.state);
  });

  it("records paidAdditional and the bound objects on the Chain Item before resolution", () => {
    const spell = unit("paid-spell", 0, {
      type: "spell",
      additionalCosts: [
        {
          id: "kill",
          optional: true,
          cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
          bind: "paidUnit",
        },
      ],
    });
    const defs = { ...DEFS, [spell.id]: spell };
    const game = scenario({ p1: { hand: ["paid-spell"], base: ["victim"] } }, defs, [
      ...scripts,
      { name: "paid-spell", abilities: [], additionalCosts: spell.additionalCosts },
    ]);
    const victimId = idsWithDef(game, "p1", "base", "victim")[0]!;
    game.play("paid-spell");
    answer(game, true);
    const item = game.state.chain.items[0]!;
    expect(item.payload.paidAdditional).toEqual(["kill"]);
    expect(item.frame?.paidAdditional).toEqual(["kill"]);
    expect(item.frame?.bindings.paidUnit).toHaveLength(1);
    const bound = (item.frame?.bindings.paidUnit as CardInstanceId[])[0]!;
    expect(game.state.cards[bound]!.defId).toBe("victim");
    expect(game.state.cards[victimId]).toBeUndefined();
    resolveAll(game);
    assertConservation(game.state);
  });

  it("rejects a mandatory additional cost that cannot be paid", () => {
    const spell = unit("mandatory-discard", 0, {
      type: "spell",
      additionalCosts: [{ id: "discard", cost: { discard: { count: 1 } } }],
    });
    const defs = { ...DEFS, [spell.id]: spell };
    const game = scenario({ p1: { hand: ["mandatory-discard"] } }, defs, [
      ...scripts,
      { name: "mandatory-discard", abilities: [], additionalCosts: spell.additionalCosts },
    ]);
    expect(() => game.play("mandatory-discard")).toThrow(IllegalIntentError);
    expect(idsWithDef(game, "p1", "hand", "mandatory-discard")).toHaveLength(1);
  });

  it("keeps all cards in the catalog scripts registered for E1 cards", () => {
    for (const name of [
      "Brazen Buccaneer",
      "Call to Glory",
      "Conscription",
      "Ruthless Strike",
      "Sacrifice",
    ]) {
      expect(CARD_SCRIPTS[name], name).toBeDefined();
      expect(DEFAULT_RULES).toBeDefined();
    }
  });
});
