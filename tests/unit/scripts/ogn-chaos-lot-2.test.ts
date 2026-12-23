import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { hasRulesScript } from "@/lib/sim/cards/rules-support";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  IllegalIntentError,
  applyIntent,
  getMight,
  hashState,
  keywordsOf,
  moveCard,
  projectState,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CEMETERY_ATTENDANT } from "@/lib/sim/scripts/cards/cemetery-attendant";
import { DARIUS_HAND_OF_NOXUS } from "@/lib/sim/scripts/cards/darius-hand-of-noxus";
import { FADING_MEMORIES } from "@/lib/sim/scripts/cards/fading-memories";
import { FIGHT_OR_FLIGHT } from "@/lib/sim/scripts/cards/fight-or-flight";
import { ICATHIAN_RAIN } from "@/lib/sim/scripts/cards/icathian-rain";
import { JINX_LOOSE_CANNON } from "@/lib/sim/scripts/cards/jinx-loose-cannon";
import { JINX_REBEL } from "@/lib/sim/scripts/cards/jinx-rebel";
import { MISS_FORTUNE_BUCCANEER } from "@/lib/sim/scripts/cards/miss-fortune-buccaneer";
import { NOXIAN_GUILLOTINE } from "@/lib/sim/scripts/cards/noxian-guillotine";
import { POSSESSION } from "@/lib/sim/scripts/cards/possession";
import { REBUKE } from "@/lib/sim/scripts/cards/rebuke";
import { SCRAPHEAP } from "@/lib/sim/scripts/cards/scrapheap";
import { SEAL_OF_DISCORD } from "@/lib/sim/scripts/cards/seal-of-discord";
import { SUPER_MEGA_DEATH_ROCKET } from "@/lib/sim/scripts/cards/super-mega-death-rocket";
import { TEEMO_SCOUT } from "@/lib/sim/scripts/cards/teemo-scout";
import { THE_SYREN } from "@/lib/sim/scripts/cards/the-syren";
import { UNDERCOVER_AGENT } from "@/lib/sim/scripts/cards/undercover-agent";
import { ZAUNITE_BOUNCER } from "@/lib/sim/scripts/cards/zaunite-bouncer";
import { scenario } from "./harness";

const LOT = [
  JINX_LOOSE_CANNON,
  SUPER_MEGA_DEATH_ROCKET,
  DARIUS_HAND_OF_NOXUS,
  NOXIAN_GUILLOTINE,
  ICATHIAN_RAIN,
  CEMETERY_ATTENDANT,
  FADING_MEMORIES,
  FIGHT_OR_FLIGHT,
  JINX_REBEL,
  MISS_FORTUNE_BUCCANEER,
  POSSESSION,
  REBUKE,
  SCRAPHEAP,
  SEAL_OF_DISCORD,
  TEEMO_SCOUT,
  THE_SYREN,
  UNDERCOVER_AGENT,
  ZAUNITE_BOUNCER,
];

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const unit = (id: string, might: number, extra: Partial<CardDefinition> = {}): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});
const gear = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
const spell = (id: string, extra: Partial<CardDefinition> = {}): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...extra,
});

const rune = def("Fury Rune");
const fillerDef = unit("filler", 1);
const one = unit("one", 1);
const two = unit("two", 2);
const three = unit("three", 3);
const four = unit("four", 4);
const mighty = unit("mighty", 5);
const tank = unit("tank", 20);
const otherGear = gear("otherGear");
const discardHelper = spell("discardHelper");
const discardOpponentHelper = spell("discardOpponentHelper");
const damageAllHelper = spell("damageAllHelper");
const destroyHelper = spell("destroyHelper");
const reactionHelper = spell("reactionHelper", { keywords: [{ id: "reaction" }] });

const lotDefs = Object.fromEntries(
  LOT.map((script) => {
    const definition = free(script.name);
    return [definition.id, definition];
  }),
);
const defs: CardDefinitionMap = {
  ...lotDefs,
  [rune.id]: rune,
  [fillerDef.id]: fillerDef,
  [one.id]: one,
  [two.id]: two,
  [three.id]: three,
  [four.id]: four,
  [mighty.id]: mighty,
  [tank.id]: tank,
  [otherGear.id]: otherGear,
  [discardHelper.id]: discardHelper,
  [discardOpponentHelper.id]: discardOpponentHelper,
  [damageAllHelper.id]: damageAllHelper,
  [destroyHelper.id]: destroyHelper,
  [reactionHelper.id]: reactionHelper,
};

const scriptHelpers = [
  { name: "discardHelper", abilities: [], effect: { kind: "discard", amount: 1 } },
  {
    name: "discardOpponentHelper",
    abilities: [],
    effect: { kind: "discard", who: "opponent", amount: 1 },
  },
  {
    name: "damageAllHelper",
    abilities: [],
    effect: { kind: "deal", target: { type: "unit" }, amount: 1 },
  },
  {
    name: "destroyHelper",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: ["unit", "gear"] },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "kill", target: { bound: "target" } },
      ],
    },
  },
  { name: "reactionHelper", abilities: [], effect: { kind: "draw", amount: 0 } },
];

const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT, ...scriptHelpers];

const cardIdByName = Object.fromEntries(LOT.map((script) => [script.name, free(script.name).id]));
const cardId = (name: string): string => cardIdByName[name]!;

type Game = ReturnType<typeof makeGame>;
const makeGame = (setup: Parameters<typeof scenario>[0]) =>
  scenario(
    {
      p1: { mainDeck: Array<string>(8).fill(fillerDef.id), ...setup.p1 },
      p2: { mainDeck: Array<string>(8).fill(fillerDef.id), ...setup.p2 },
    },
    defs,
    scripts,
  );

const zoneIds = (game: Game, seat: Seat, zone: "hand" | "base" | "trash" | "mainDeck") =>
  game.state.players[seat][zone];
const named = (
  game: Game,
  seat: Seat,
  zone: "hand" | "base" | "trash" | "mainDeck",
  defId: string,
) => zoneIds(game, seat, zone).filter((id) => game.state.cards[id]?.defId === defId);
const defOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.defId;
const mightOf = (game: Game, id: CardInstanceId) =>
  getMight(game.state, game.defs, id, DEFAULT_RULES.effectProviders);
const bf = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

function place(game: Game, ids: readonly CardInstanceId[], where: 0 | 1 | "base", seat?: Seat) {
  game.edit((draft) => {
    for (const id of ids) {
      if (where === "base") {
        moveCard(draft, id, { zone: "base", seat: seat ?? draft.cards[id]!.controller });
      } else {
        moveCard(draft, id, { zone: "battlefield", battlefield: where, slot: "units" });
      }
    }
    if (where !== "base" && seat !== undefined) draft.battlefields[where]!.controller = seat;
  });
}

function toTrash(game: Game, id: CardInstanceId, seat: Seat) {
  game.edit((draft) => {
    moveCard(draft, id, { zone: "trash", seat });
  });
}

function control(game: Game, index: 0 | 1, seat: Seat | null) {
  game.edit((draft) => {
    draft.battlefields[index]!.controller = seat;
  });
}

function offered(game: Game): string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return [...(decision.options as readonly CardInstanceId[])].map(String).sort();
}

/** Passes Priority and answers pending decisions with the supplied answers. */
function finish(game: Game, answers: readonly unknown[] = []) {
  const queue = [...answers];
  for (let guard = 0; guard < 80; guard++) {
    if (game.state.pendingDecision !== null) {
      if (queue.length === 0) {
        throw new Error(`Unexpected decision: ${game.state.pendingDecision.kind}`);
      }
      game.decide(queue.shift());
    } else if (game.state.chain.items.length > 0) {
      game.passBoth();
    } else {
      return;
    }
  }
  throw new Error("The chain did not settle");
}

/** Plays `defId` and consumes play-time decisions from `answers`, then settles the chain. */
function cast(game: Game, defId: string, answers: readonly unknown[] = []) {
  const queue = [...answers];
  game.play(defId);
  while (game.state.pendingDecision !== null) {
    if (queue.length === 0) {
      throw new Error(`Unexpected play decision: ${game.state.pendingDecision.kind}`);
    }
    game.decide(queue.shift());
  }
  finish(game, queue);
}

function rejectionOf(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(CARD_SCRIPTS)).toEqual(
      expect.arrayContaining(LOT.map((script) => script.name)),
    );
    for (const { name } of LOT) expect(hasRulesScript(name), name).toBe(true);
  });

  it("make toCardDefinition carry their abilities, effects and keywords", () => {
    for (const { name } of LOT) {
      const definition = toCardDefinition(findCatalogCard(name)!);
      const hasCode =
        definition.abilities !== undefined ||
        definition.keywords !== undefined ||
        definition.effect !== undefined;
      expect(hasCode, name).toBe(true);
    }
  });

  it("keeps the printed timing and keyword text", () => {
    const keywordsOfCard = (name: string) =>
      toCardDefinition(findCatalogCard(name)!).keywords?.map(({ id }) => id) ?? [];
    expect(keywordsOfCard("Noxian Guillotine")).toContain("action");
    expect(keywordsOfCard("Fight or Flight")).toEqual(expect.arrayContaining(["hidden", "action"]));
    expect(keywordsOfCard("Possession")).toContain("action");
    expect(keywordsOfCard("Rebuke")).toContain("action");
    expect(keywordsOfCard("Teemo - Scout")).toContain("hidden");
  });
});

describe("Jinx - Loose Cannon", () => {
  const jinx = cardId("Jinx - Loose Cannon");

  function reachNextTurn(hand: number) {
    const game = makeGame({
      p1: {
        legend: jinx,
        hand: Array<string>(hand).fill(fillerDef.id),
        mainDeck: Array<string>(5).fill(fillerDef.id),
      },
    });
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    finish(game);
    return game;
  }

  it.each([
    [0, 2],
    [1, 3],
  ])(
    "draws 1 at the start of its controller's Beginning Phase with %i in hand",
    (before, after) => {
      expect(zoneIds(reachNextTurn(before), "p1", "hand")).toHaveLength(after);
    },
  );

  it("does not draw with 2 cards in hand", () => {
    expect(zoneIds(reachNextTurn(2), "p1", "hand")).toHaveLength(3);
  });

  it("does not trigger during the opponent's Beginning Phase", () => {
    const game = makeGame({ p1: { legend: jinx } });
    game.apply({ type: "endTurn", seat: "p1" });
    expect(zoneIds(game, "p1", "hand")).toHaveLength(0);
  });
});

describe("Super Mega Death Rocket!", () => {
  const rocket = cardId("Super Mega Death Rocket!");

  function conquerWith(game: Game, unitId: CardInstanceId) {
    control(game, 0, null);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
  }

  it("deals 5 to a unit and goes to the trash", () => {
    const game = makeGame({ p1: { hand: [rocket] }, p2: { base: [tank.id] } });
    const target = zoneIds(game, "p2", "base")[0]!;
    cast(game, rocket);
    expect(game.state.cards[target]!.damage).toBe(5);
    expect(named(game, "p1", "trash", rocket)).toHaveLength(1);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [rocket] } });
    expect(rejectionOf(() => game.play(rocket)).code).toBe("no_legal_targets");
  });

  it("returns from the trash on conquer after discarding 1 when the may is accepted", () => {
    const game = makeGame({
      p1: { hand: [rocket, fillerDef.id], base: [one.id] },
      p2: { base: [tank.id] },
    });
    cast(game, rocket, [[zoneIds(game, "p2", "base")[0]!]]);
    const unitId = zoneIds(game, "p1", "base")[0]!;
    conquerWith(game, unitId);
    finish(game, [true]);
    expect(named(game, "p1", "hand", rocket)).toHaveLength(1);
    expect(named(game, "p1", "trash", fillerDef.id)).toHaveLength(1);
  });

  it("stays in the trash when the may is declined", () => {
    const game = makeGame({
      p1: { hand: [rocket, fillerDef.id], base: [one.id] },
      p2: { base: [tank.id] },
    });
    cast(game, rocket, [[zoneIds(game, "p2", "base")[0]!]]);
    conquerWith(game, zoneIds(game, "p1", "base")[0]!);
    finish(game, [false]);
    expect(named(game, "p1", "trash", rocket)).toHaveLength(1);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(1);
  });

  it("does not offer the may with no card in hand", () => {
    const game = makeGame({ p1: { hand: [rocket], base: [tank.id] } });
    cast(game, rocket, [[zoneIds(game, "p2", "base")[0]!]]);
    conquerWith(game, zoneIds(game, "p1", "base")[0]!);
    expect(game.state.pendingDecision).toBeNull();
    finish(game);
    expect(named(game, "p1", "trash", rocket)).toHaveLength(1);
  });
});

describe("Darius - Hand of Noxus", () => {
  const darius = cardId("Darius - Hand of Noxus");

  it("needs Legion: cannot be activated before another card is played", () => {
    const game = makeGame({ p1: { legend: darius, hand: [fillerDef.id] } });
    const [legend] = game.state.players.p1.legendZone;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend!,
          abilityId: "addEnergy",
        }),
      ).code,
    ).toBe("condition_not_met");
  });

  it("is an [Add] [1] for [E] after another card was played, and exhausts the legend", () => {
    const game = makeGame({ p1: { legend: darius, hand: [fillerDef.id] } });
    const [legend] = game.state.players.p1.legendZone;
    cast(game, fillerDef.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend!,
      abilityId: "addEnergy",
    });
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend!,
          abilityId: "addEnergy",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction], usable on the opponent's turn after a card was played", () => {
    const game = makeGame({ p1: { legend: darius, hand: [reactionHelper.id] } });
    const [legend] = game.state.players.p1.legendZone;
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    const card = zoneIds(game, "p1", "hand")[0]!;
    game.apply({ type: "playCard", seat: "p1", cardId: card });
    finish(game);
    game.edit((draft) => {
      draft.chain.priority = "p1";
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend!,
      abilityId: "addEnergy",
    });
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
  });
});

describe("Noxian Guillotine", () => {
  const guillotine = cardId("Noxian Guillotine");

  it("with Legion kills the chosen unit now", () => {
    const game = makeGame({
      p1: { hand: [guillotine, reactionHelper.id] },
      p2: { base: [tank.id] },
    });
    const target = zoneIds(game, "p2", "base")[0]!;
    cast(game, reactionHelper.id);
    cast(game, guillotine, [[target]]);
    expect(game.state.cards[target]).toBeUndefined();
    expect(named(game, "p2", "trash", tank.id)).toHaveLength(1);
  });

  it("without Legion kills it the next time it takes damage this turn", () => {
    const game = makeGame({
      p1: { hand: [guillotine, damageAllHelper.id] },
      p2: { base: [tank.id] },
    });
    const target = zoneIds(game, "p2", "base")[0]!;
    cast(game, guillotine, [[target]]);
    expect(game.state.cards[target]).toBeDefined();
    cast(game, damageAllHelper.id);
    expect(game.state.cards[target]).toBeUndefined();
    expect(named(game, "p2", "trash", tank.id)).toHaveLength(1);
  });

  it("does not kill a unit that never takes damage this turn, and the delayed effect expires", () => {
    const game = makeGame({
      p1: { hand: [guillotine, damageAllHelper.id] },
      p2: { base: [tank.id] },
    });
    const target = zoneIds(game, "p2", "base")[0]!;
    cast(game, guillotine, [[target]]);
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    cast(game, damageAllHelper.id);
    expect(game.state.cards[target]).toBeDefined();
    expect(game.state.cards[target]!.damage).toBe(1);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [guillotine] } });
    expect(rejectionOf(() => game.play(guillotine)).code).toBe("no_legal_targets");
  });
});

describe("Icathian Rain: Deal 2 to a unit. six times (errata oficial)", () => {
  const rain = cardId("Icathian Rain");

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [rain] } });
    expect(rejectionOf(() => game.play(rain)).code).toBe("no_legal_targets");
  });

  it("chooses six targets while playing and deals 2 to each chosen unit", () => {
    const game = makeGame({ p1: { hand: [rain] }, p2: { base: [tank.id, tank.id] } });
    const [a, b] = zoneIds(game, "p2", "base");
    game.play(rain);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    for (const target of [a, a, a, b, b, b]) {
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([target]);
    }
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]!.kind).toBe("card");
    finish(game);
    expect(game.state.cards[a!]!.damage).toBe(6);
    expect(game.state.cards[b!]!.damage).toBe(6);
  });

  it("allows six distinct targets, one per line", () => {
    const game = makeGame({
      p1: { hand: [rain] },
      p2: { base: Array<string>(6).fill(tank.id) },
    });
    const targets = zoneIds(game, "p2", "base");
    expect(targets).toHaveLength(6);
    game.play(rain);
    for (const target of targets) {
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([target]);
    }
    expect(game.state.chain.items).toHaveLength(1);
    finish(game);
    for (const target of targets) expect(game.state.cards[target]!.damage).toBe(2);
  });

  it("allows every instruction to target the same unit: 12 damage", () => {
    const game = makeGame({ p1: { hand: [rain] }, p2: { base: [tank.id] } });
    const target = zoneIds(game, "p2", "base")[0]!;
    cast(game, rain);
    expect(game.state.cards[target]!.damage).toBe(12);
  });
});

describe("Cemetery Attendant", () => {
  const attendant = cardId("Cemetery Attendant");

  it("returns the chosen friendly unit from the trash, not the opponent's", () => {
    const game = makeGame({
      p1: { hand: [attendant], base: [one.id, fillerDef.id] },
      p2: { base: [two.id] },
    });
    const [mineA, mineB] = zoneIds(game, "p1", "base");
    const theirs = zoneIds(game, "p2", "base")[0]!;
    toTrash(game, mineA!, "p1");
    toTrash(game, mineB!, "p1");
    toTrash(game, theirs, "p2");
    const trash = zoneIds(game, "p1", "trash");
    const chosen = trash.find((id) => defOf(game, id) === fillerDef.id)!;
    cast(game, attendant, [[chosen]]);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", one.id)).toHaveLength(1);
    expect(named(game, "p2", "trash", two.id)).toHaveLength(1);
  });

  it("does nothing with no unit in the trash, and with only a spell", () => {
    const empty = makeGame({ p1: { hand: [attendant] } });
    cast(empty, attendant);
    expect(named(empty, "p1", "base", attendant)).toHaveLength(1);
    expect(empty.state.pendingDecision).toBeNull();

    const withSpell = makeGame({ p1: { hand: [attendant, reactionHelper.id] } });
    const spellCard = zoneIds(withSpell, "p1", "hand").find(
      (id) => defOf(withSpell, id) === reactionHelper.id,
    )!;
    toTrash(withSpell, spellCard, "p1");
    cast(withSpell, attendant);
    expect(named(withSpell, "p1", "base", attendant)).toHaveLength(1);
    expect(withSpell.state.pendingDecision).toBeNull();
  });
});

describe("Fading Memories", () => {
  const fading = cardId("Fading Memories");

  it("gives [Temporary] to a unit at a battlefield, which dies at its controller's Beginning Phase", () => {
    const game = makeGame({
      p1: { hand: [fading] },
      p2: { base: [tank.id, one.id] },
    });
    const [atField, inBase] = zoneIds(game, "p2", "base");
    place(game, [atField!], 0, "p2");
    cast(game, fading);
    expect(
      keywordsOf(game.state, game.defs, atField!, DEFAULT_RULES.effectProviders).some(
        ({ id }) => id === "temporary",
      ),
    ).toBe(true);
    game.apply({ type: "endTurn", seat: "p1" });
    finish(game);
    expect(named(game, "p2", "trash", tank.id)).toHaveLength(1);
    expect(game.state.cards[inBase!]).toBeDefined();
  });

  it("can target a gear; a unit in a base is not a legal target", () => {
    const game = makeGame({
      p1: { hand: [fading], base: [otherGear.id, otherGear.id, tank.id] },
    });
    const gears = zoneIds(game, "p1", "base").filter((id) => defOf(game, id) === otherGear.id);
    const baseUnit = zoneIds(game, "p1", "base").find((id) => defOf(game, id) === tank.id)!;
    game.play(fading);
    expect(offered(game)).toEqual(gears.map(String).sort());
    expect(offered(game)).not.toContain(baseUnit!);
    const chosen = gears[0]!;
    game.decide([chosen]);
    finish(game);
    expect(
      keywordsOf(game.state, game.defs, chosen, DEFAULT_RULES.effectProviders).some(
        ({ id }) => id === "temporary",
      ),
    ).toBe(true);
    expect(
      keywordsOf(game.state, game.defs, baseUnit, DEFAULT_RULES.effectProviders).some(
        ({ id }) => id === "temporary",
      ),
    ).toBe(false);
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    finish(game);
    expect(named(game, "p1", "trash", otherGear.id)).toHaveLength(1);
  });

  it("rejects the play with only a unit in a base", () => {
    const game = makeGame({ p1: { hand: [fading], base: [tank.id] } });
    expect(rejectionOf(() => game.play(fading)).code).toBe("no_legal_targets");
  });
});

describe("Fight or Flight", () => {
  const fight = cardId("Fight or Flight");

  it("has [Hidden] and can be hidden", () => {
    const game = makeGame({ p1: { hand: [fight] } });
    const card = zoneIds(game, "p1", "hand")[0]!;
    expect(
      keywordsOf(game.state, game.defs, card, DEFAULT_RULES.effectProviders).map(({ id }) => id),
    ).toContain("hidden");
    control(game, 0, "p1");
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: card,
      battlefieldId: bf(game, 0).card,
    });
    expect(game.state.battlefields[0]!.facedown).not.toBeNull();
  });

  it("moves a unit from a battlefield to its base", () => {
    const game = makeGame({
      p1: { hand: [fight], base: [one.id] },
      p2: { base: [tank.id] },
    });
    const [friendly, enemy] = [zoneIds(game, "p1", "base")[0]!, zoneIds(game, "p2", "base")[0]!];
    place(game, [friendly], 1, "p1");
    place(game, [enemy], 0, "p2");
    cast(game, fight, [[enemy]]);
    expect(bf(game, 0).units).toEqual([]);
    expect(named(game, "p2", "base", tank.id)).toHaveLength(1);
    expect(bf(game, 1).units).toEqual([friendly]);
  });

  it("rejects the play with only a unit in a base", () => {
    const game = makeGame({ p1: { hand: [fight], base: [tank.id] } });
    expect(rejectionOf(() => game.play(fight)).code).toBe("no_legal_targets");
  });
});

describe("Jinx - Rebel", () => {
  const rebel = cardId("Jinx - Rebel");

  it("readies and gets +1 Might this turn when you discard", () => {
    const game = makeGame({ p1: { base: [rebel], hand: [discardHelper.id, fillerDef.id] } });
    const jinx = zoneIds(game, "p1", "base")[0]!;
    game.edit((draft) => {
      draft.cards[jinx]!.exhausted = true;
    });
    cast(game, discardHelper.id);
    expect(game.state.cards[jinx]!.exhausted).toBe(false);
    expect(mightOf(game, jinx)).toBe(6);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, jinx)).toBe(5);
  });

  it("does not trigger when the opponent discards", () => {
    const game = makeGame({
      p1: { base: [rebel], hand: [discardOpponentHelper.id] },
      p2: { hand: [fillerDef.id] },
    });
    const jinx = zoneIds(game, "p1", "base")[0]!;
    game.edit((draft) => {
      draft.cards[jinx]!.exhausted = true;
    });
    cast(game, discardOpponentHelper.id);
    expect(game.state.cards[jinx]!.exhausted).toBe(true);
    expect(mightOf(game, jinx)).toBe(5);
    expect(zoneIds(game, "p2", "trash")).toHaveLength(1);
  });
});

describe("Miss Fortune - Buccaneer", () => {
  const mf = cardId("Miss Fortune - Buccaneer");

  it("may be played to an open battlefield", () => {
    const game = makeGame({ p1: { hand: [mf] } });
    game.play(mf, { location: { kind: "battlefield", id: bf(game, 0).card } });
    expect(bf(game, 0).units).toHaveLength(1);
    expect(defOf(game, bf(game, 0).units[0]!)).toBe(mf);
  });

  it("rejects the play to a battlefield that is not open", () => {
    const game = makeGame({ p1: { hand: [mf] }, p2: { base: [one.id] } });
    const unit = zoneIds(game, "p2", "base")[0]!;
    place(game, [unit], 1, "p2");
    expect(
      rejectionOf(() => game.play(mf, { location: { kind: "battlefield", id: bf(game, 1).card } }))
        .code,
    ).toBe("invalid_location");
  });

  it("lets friendly units be played to open battlefields while she is on the board", () => {
    const game = makeGame({ p1: { base: [mf], hand: [one.id] } });
    game.play(one.id, { location: { kind: "battlefield", id: bf(game, 0).card } });
    expect(bf(game, 0).units).toHaveLength(1);
    expect(defOf(game, bf(game, 0).units[0]!)).toBe(one.id);
  });

  it("does not grant the permission while she is only in hand", () => {
    const game = makeGame({ p1: { hand: [mf, one.id] } });
    expect(
      rejectionOf(() =>
        game.play(one.id, { location: { kind: "battlefield", id: bf(game, 0).card } }),
      ).code,
    ).toBe("invalid_location");
  });
});

describe("Possession", () => {
  const possession = cardId("Possession");

  it("takes control of an enemy unit at a battlefield and recalls it to your base", () => {
    const game = makeGame({ p1: { hand: [possession] }, p2: { base: [tank.id, one.id] } });
    const [enemy, baseEnemy] = zoneIds(game, "p2", "base");
    place(game, [enemy!], 0, "p2");
    cast(game, possession);
    expect(game.state.cards[enemy!]!.controller).toBe("p1");
    expect(named(game, "p1", "base", tank.id)).toContain(enemy);
    expect(bf(game, 0).units).toEqual([]);
    expect(game.state.cards[baseEnemy!]!.controller).toBe("p2");
  });

  it("only offers enemy units at a battlefield", () => {
    const game = makeGame({
      p1: { hand: [possession], base: [one.id] },
      p2: { base: [tank.id, two.id, three.id] },
    });
    const friendly = zoneIds(game, "p1", "base")[0]!;
    const [enemyA, enemyB, enemyInBase] = zoneIds(game, "p2", "base");
    place(game, [friendly], 0, "p1");
    place(game, [enemyA!], 0, "p2");
    place(game, [enemyB!], 1, "p2");
    game.play(possession);
    expect(offered(game)).toEqual([enemyA!, enemyB!].map(String).sort());
    expect(offered(game)).not.toContain(enemyInBase!);
  });

  it("rejects the play with only an enemy unit in a base", () => {
    const game = makeGame({ p1: { hand: [possession] }, p2: { base: [tank.id] } });
    expect(rejectionOf(() => game.play(possession)).code).toBe("no_legal_targets");
  });
});

describe("Rebuke", () => {
  const rebuke = cardId("Rebuke");

  it("returns a unit at a battlefield to its owner's hand", () => {
    const game = makeGame({ p1: { hand: [rebuke] }, p2: { base: [tank.id] } });
    const target = zoneIds(game, "p2", "base")[0]!;
    place(game, [target], 0, "p2");
    cast(game, rebuke);
    expect(bf(game, 0).units).toEqual([]);
    expect(named(game, "p2", "hand", tank.id)).toHaveLength(1);
  });

  it("rejects the play with only a unit in a base", () => {
    const game = makeGame({ p1: { hand: [rebuke] }, p2: { base: [tank.id] } });
    expect(rejectionOf(() => game.play(rebuke)).code).toBe("no_legal_targets");
  });
});

describe("Scrapheap", () => {
  const scrapheap = cardId("Scrapheap");

  it("draws 1 when played", () => {
    const game = makeGame({ p1: { hand: [scrapheap], mainDeck: [fillerDef.id] } });
    cast(game, scrapheap);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(1);
    expect(named(game, "p1", "base", scrapheap)).toHaveLength(1);
  });

  it("draws 1 when discarded", () => {
    const game = makeGame({
      p1: { hand: [scrapheap, discardHelper.id], mainDeck: [fillerDef.id] },
    });
    cast(game, discardHelper.id);
    expect(named(game, "p1", "trash", scrapheap)).toHaveLength(1);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(1);
  });

  it("draws 1 when killed", () => {
    const game = makeGame({
      p1: { base: [scrapheap], hand: [destroyHelper.id], mainDeck: [fillerDef.id] },
    });
    cast(game, destroyHelper.id);
    expect(named(game, "p1", "trash", scrapheap)).toHaveLength(1);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(1);
  });
});

describe("Seal of Discord", () => {
  const seal = cardId("Seal of Discord");

  it("exhausts to add [Chaos] and cannot be reused while exhausted", () => {
    const game = makeGame({ p1: { base: [seal] } });
    const sealId = zoneIds(game, "p1", "base")[0]!;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: sealId,
      abilityId: "addChaos",
    });
    expect(game.state.runePools.p1.power.chaos).toBe(1);
    expect(game.state.cards[sealId]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: sealId,
          abilityId: "addChaos",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction] ability, usable on the opponent's turn", () => {
    const game = makeGame({ p1: { base: [seal] } });
    const sealId = zoneIds(game, "p1", "base")[0]!;
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(game.defs[seal]!.abilities![0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "reaction" }],
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: sealId,
      abilityId: "addChaos",
    });
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });
});

describe("Teemo - Scout", () => {
  const teemo = cardId("Teemo - Scout");

  it("has [Hidden] and can be hidden", () => {
    const game = makeGame({ p1: { hand: [teemo] } });
    const card = zoneIds(game, "p1", "hand")[0]!;
    expect(
      keywordsOf(game.state, game.defs, card, DEFAULT_RULES.effectProviders).map(({ id }) => id),
    ).toContain("hidden");
    control(game, 0, "p1");
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: card,
      battlefieldId: bf(game, 0).card,
    });
    expect(bf(game, 0).facedown).not.toBeNull();
  });

  it("gives itself +3 Might this turn when played", () => {
    const game = makeGame({ p1: { hand: [teemo] } });
    cast(game, teemo);
    const id = named(game, "p1", "base", teemo)[0]!;
    expect(mightOf(game, id)).toBe(4);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, id)).toBe(1);
  });
});

describe("The Syren", () => {
  const syren = cardId("The Syren");

  it("pays [1] and exhausts to move a friendly unit at a battlefield to your base", () => {
    const game = makeGame({
      p1: { base: [syren, tank.id] },
      p2: { base: [one.id] },
    });
    const [syrenId, tankId] = zoneIds(game, "p1", "base");
    const enemyId = zoneIds(game, "p2", "base")[0]!;
    place(game, [tankId!, enemyId], 0, "p2");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: syrenId!,
      abilityId: "moveToBase",
    });
    finish(game);
    expect(named(game, "p1", "base", tank.id)).toContain(tankId);
    expect(bf(game, 0).units).toEqual([enemyId]);
    expect(game.state.cards[syrenId!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects the activation without the Energy or without a friendly unit at a battlefield", () => {
    const noEnergy = makeGame({ p1: { base: [syren, tank.id] } });
    const tankId = zoneIds(noEnergy, "p1", "base").find((id) => defOf(noEnergy, id) === tank.id)!;
    place(noEnergy, [tankId], 0, "p1");
    expect(
      rejectionOf(() =>
        noEnergy.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: zoneIds(noEnergy, "p1", "base")[0]!,
          abilityId: "moveToBase",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const noTarget = makeGame({ p1: { base: [syren, tank.id] } });
    noTarget.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(
      rejectionOf(() =>
        noTarget.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: zoneIds(noTarget, "p1", "base")[0]!,
          abilityId: "moveToBase",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});

describe("Undercover Agent", () => {
  const agent = cardId("Undercover Agent");

  it("Deathknell discards 2, then draws 2, keeping the discard choice hidden", () => {
    const game = makeGame({
      p1: {
        base: [agent],
        hand: [destroyHelper.id, fillerDef.id, fillerDef.id, fillerDef.id],
        mainDeck: Array<string>(4).fill(fillerDef.id),
      },
    });
    const fillers = zoneIds(game, "p1", "hand").filter((id) => defOf(game, id) === fillerDef.id);
    game.play(destroyHelper.id);
    for (let guard = 0; guard < 30 && game.state.pendingDecision === null; guard++) {
      expect(game.state.chain.items.length).toBeGreaterThan(0);
      game.passBoth();
    }
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      options: fillers,
    });
    const view = projectState(game.state, "p2");
    expect(view.pendingDecision).toMatchObject({ options: [null, null, null] });
    for (const filler of fillers) expect(Object.hasOwn(view.cards, filler)).toBe(false);
    game.decide([fillers[0], fillers[1]]);
    finish(game);
    expect(named(game, "p1", "trash", fillerDef.id)).toHaveLength(2);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(3);
  });

  it("still draws 2 with an empty hand", () => {
    const game = makeGame({
      p1: { base: [agent], hand: [destroyHelper.id], mainDeck: [fillerDef.id, fillerDef.id] },
    });
    cast(game, destroyHelper.id);
    expect(named(game, "p1", "trash", agent)).toHaveLength(1);
    expect(named(game, "p1", "hand", fillerDef.id)).toHaveLength(2);
  });

  it("does not trigger when another unit dies", () => {
    const game = makeGame({
      p1: { base: [agent, one.id], hand: [destroyHelper.id] },
    });
    const other = zoneIds(game, "p1", "base").find((id) => defOf(game, id) === one.id)!;
    cast(game, destroyHelper.id, [[other]]);
    expect(named(game, "p1", "trash", one.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", agent)).toHaveLength(0);
    expect(zoneIds(game, "p1", "hand")).toEqual([]);
  });
});

describe("Zaunite Bouncer", () => {
  const bouncer = cardId("Zaunite Bouncer");

  it("returns another unit at a battlefield to its owner's hand", () => {
    const game = makeGame({ p1: { hand: [bouncer] }, p2: { base: [tank.id] } });
    const [enemy] = zoneIds(game, "p2", "base");
    place(game, [enemy!], 0, "p2");
    cast(game, bouncer);
    expect(named(game, "p2", "hand", tank.id)).toHaveLength(1);
    expect(bf(game, 0).units).toEqual([]);
  });

  it("asks between other units at battlefields and offers no unit in a base", () => {
    const game = makeGame({
      p1: { hand: [bouncer], base: [one.id] },
      p2: { base: [tank.id, two.id] },
    });
    const friendly = zoneIds(game, "p1", "base")[0]!;
    const [enemy, inBase] = zoneIds(game, "p2", "base");
    place(game, [friendly], 1, "p1");
    place(game, [enemy!], 0, "p2");
    game.play(bouncer);
    expect(offered(game)).toEqual([friendly, enemy!].map(String).sort());
    expect(offered(game)).not.toContain(inBase!);
    game.decide([friendly]);
    finish(game);
    expect(named(game, "p1", "hand", one.id)).toHaveLength(1);
  });

  it("does not target itself and does nothing without another unit at a battlefield", () => {
    const game = makeGame({
      p1: { hand: [bouncer] },
      p2: { base: [tank.id] },
    });
    control(game, 0, "p1");
    game.play(bouncer, { location: { kind: "battlefield", id: bf(game, 0).card } });
    finish(game);
    expect(bf(game, 0).units).toHaveLength(1);
    expect(defOf(game, bf(game, 0).units[0]!)).toBe(bouncer);
    expect(named(game, "p1", "hand", bouncer)).toHaveLength(0);
    expect(named(game, "p2", "base", tank.id)).toHaveLength(1);

    const baseOnly = makeGame({ p1: { hand: [bouncer] }, p2: { base: [tank.id] } });
    cast(baseOnly, bouncer);
    expect(named(baseOnly, "p2", "base", tank.id)).toHaveLength(1);
    expect(named(baseOnly, "p1", "base", bouncer)).toHaveLength(1);
  });
});

describe("determinism", () => {
  it("replays the same intents to the same state", () => {
    const rain = cardId("Icathian Rain");
    const run = () => {
      const game = makeGame({
        p1: { hand: [rain] },
        p2: { base: [tank.id, tank.id] },
      });
      const start = game.state;
      const [a, b] = zoneIds(game, "p2", "base");
      const intents: IntentInput[] = [];
      const apply = (intent: IntentInput) => {
        const result = game.apply(intent);
        intents.push(result.intent);
        return result;
      };
      const passBoth = () => {
        apply({ type: "passPriority", seat: game.state.chain.priority! });
        apply({ type: "passPriority", seat: game.state.chain.priority! });
      };
      intents.push(game.play(rain).intent);
      for (const target of [a, a, a, b, b, b]) {
        const decision = game.state.pendingDecision!;
        apply({
          type: "decide",
          seat: decision.seat,
          decisionId: decision.id,
          answer: [target],
        });
      }
      while (game.state.chain.items.length > 0) passBoth();
      let replayed = start;
      for (const intent of intents) replayed = applyIntent(replayed, intent, game.defs).state;
      return {
        state: game.state,
        replayed,
        intents,
      };
    };
    const first = run();
    const second = run();
    expect(hashState(first.state)).toBe(hashState(second.state));
    expect(hashState(first.replayed)).toBe(hashState(first.state));
    expect(first.intents).toEqual(second.intents);
  });
});
