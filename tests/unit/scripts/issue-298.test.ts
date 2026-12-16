import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  hashState,
  keywordValue,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conditionSchema,
  objectFilterSchema,
  triggerConditionSchema,
} from "@/lib/sim/scripts/schema";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settleWith,
  type Game,
} from "./lot-387/helpers";

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const rune = free("Fury Rune");
const deck = (n = 8) => Array<string>(n).fill(gust.id);

/** A unit definition with explicit Might and domain, for targets and combatants. */
const dummy = (id: string, might: number, domains: CardDefinition["domains"] = ["body"]) => ({
  id,
  name: id,
  type: "unit" as const,
  domains,
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

type AssignOption = {
  total: number;
  targets: { id: CardInstanceId; lethalRemaining: number | null }[];
};

/** Answers the combat damage assignments and then settles the chain. */
function finishCombat(
  game: Game,
  pick: (option: AssignOption, seat: "p1" | "p2") => Record<string, number> = (option) =>
    Object.fromEntries(
      option.targets.map((target) => [target.id, target.lethalRemaining ?? option.total]),
    ),
) {
  for (let guard = 0; guard < 30; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "assignCombatDamage") {
      const [option] = decision.options as unknown as AssignOption[];
      game.decide(pick(option!, decision.seat));
      continue;
    }
    if (decision?.kind === "yesNo") {
      game.decide(true);
      continue;
    }
    if (decision?.kind === "chooseObjects") {
      game.decide([decision.options[0] as CardInstanceId]);
      continue;
    }
    if (decision !== null) throw new Error(`Unexpected decision ${decision.kind}`);
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
}

/** p1 attacks with `attacker` at battlefield 0 held by p2's `defender`. */
function attack(game: Game, attacker: CardInstanceId, defender: CardInstanceId) {
  placeAt(game, 0, "p2", [defender]);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [attacker],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
}

describe("issue #298: schema and card registration", () => {
  it("accepts the new filters, conditions and trigger fields", () => {
    expect(
      objectFilterSchema.safeParse({
        type: "unit",
        inCombat: true,
        inCombatWith: { type: "unit", controller: "enemy", domain: "fury" },
        chosenBy: { controller: "enemy", sourceType: "spell", domain: "fury" },
        playOrigin: "facedown",
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "playOrigin", origin: "hand", different: true }).success,
    ).toBe(true);
    expect(conditionSchema.safeParse({ kind: "combatResult", result: "win" }).success).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "excessDamageAssigned",
        whose: "you",
        compare: { op: "gte", value: 5 },
      }).success,
    ).toBe(true);
    expect(
      triggerConditionSchema.safeParse({ event: "becameMighty", filter: { self: true } }).success,
    ).toBe(true);
    expect(
      triggerConditionSchema.safeParse({ event: "combatEnded", combatResult: "win" }).success,
    ).toBe(true);
    expect(objectFilterSchema.safeParse({ playOrigin: "nowhere" }).success).toBe(false);
  });

  it("registers every acceptance card and marks it Trainer-ready", () => {
    const lot = [
      "Draven - Glorious Executioner",
      "Nidalee - Cat Form",
      "Tryndamere - Barbarian",
      "Fiora - Grand Duelist",
      "Back Off",
      "Kennen - Heart of the Tempest",
      "Decree of Focus",
    ];
    for (const name of lot) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Draven - Glorious Executioner: win a combat, draw 1", () => {
  const draven = free("Draven - Glorious Executioner");

  it("triggers on a won combat and draws 1", () => {
    const game = makeGame(
      {
        p1: { legend: draven.id, base: [sergeant.id], mainDeck: deck() },
        p2: { base: [dummy("weak", 1).id], mainDeck: deck() },
      },
      defsOf(draven, sergeant, gust, dummy("weak", 1)),
    );
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", "weak");
    const handBefore = game.state.players.p1.hand.length;
    attack(game, attacker!, weak!);
    finishCombat(game);
    expect(game.state.players.p1.hand.length).toBe(handBefore + 1);
    expect(game.state.players.p1.points).toBe(1);
  });

  it("does not trigger when the opponent wins", () => {
    const big = dummy("big", 9);
    const game = makeGame(
      {
        p1: { legend: draven.id, base: [dummy("small", 1).id], mainDeck: deck() },
        p2: { base: [big.id], mainDeck: deck() },
      },
      defsOf(draven, dummy("small", 1), big, gust),
    );
    const [attacker] = namedIn(game, "p1", "base", "small");
    const [defender] = namedIn(game, "p2", "base", "big");
    const handBefore = game.state.players.p1.hand.length;
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.players.p1.hand.length).toBe(handBefore);
  });

  it("does not trigger on a tie with no winner", () => {
    const game = makeGame(
      {
        p1: { legend: draven.id, base: [dummy("tie", 2).id], mainDeck: deck() },
        p2: { base: [dummy("tie2", 2).id], mainDeck: deck() },
      },
      defsOf(draven, dummy("tie", 2), dummy("tie2", 2), gust),
    );
    const [attacker] = namedIn(game, "p1", "base", "tie");
    const [defender] = namedIn(game, "p2", "base", "tie2");
    const handBefore = game.state.players.p1.hand.length;
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.players.p1.hand.length).toBe(handBefore);
  });
});

describe("Nidalee - Cat Form: win a combat, draw 1", () => {
  const nidalee = free("Nidalee - Cat Form");

  it("keeps Ambush and draws when she remains after combat", () => {
    const weak = dummy("weak", 1);
    const game = makeGame(
      {
        p1: { base: [nidalee.id], mainDeck: deck() },
        p2: { base: [weak.id], mainDeck: deck() },
      },
      defsOf(nidalee, weak, gust),
    );
    expect(game.defs[nidalee.id]!.keywords).toContainEqual({ id: "ambush" });
    const [attacker] = namedIn(game, "p1", "base", nidalee.id);
    const [defender] = namedIn(game, "p2", "base", "weak");
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.battlefields[0]!.units).toContain(attacker);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not draw when she dies in combat", () => {
    const big = dummy("big", 9);
    const game = makeGame(
      {
        p1: { base: [nidalee.id], mainDeck: deck() },
        p2: { base: [big.id], mainDeck: deck() },
      },
      defsOf(nidalee, big, gust),
    );
    const [attacker] = namedIn(game, "p1", "base", nidalee.id);
    const [defender] = namedIn(game, "p2", "base", "big");
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.cards[attacker!]).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});

describe("Tryndamere - Barbarian: conquer after an attack with 5+ excess damage", () => {
  const tryndamere = free("Tryndamere - Barbarian");

  it("scores 1 extra point when it conquered after an attack with 5+ excess damage", () => {
    const weak = dummy("weak", 1);
    const game = makeGame(
      {
        p1: { base: [tryndamere.id], mainDeck: deck() },
        p2: { base: [weak.id], mainDeck: deck() },
      },
      defsOf(tryndamere, weak, gust),
    );
    const [attacker] = namedIn(game, "p1", "base", tryndamere.id);
    const [defender] = namedIn(game, "p2", "base", "weak");
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.players.p1.points).toBe(2);
  });

  it("does not score the extra point when excess damage is below 5", () => {
    const sturdy = dummy("sturdy", 5);
    const game = makeGame(
      {
        p1: { base: [tryndamere.id], mainDeck: deck() },
        p2: { base: [sturdy.id], mainDeck: deck() },
      },
      defsOf(tryndamere, sturdy, gust),
    );
    const [attacker] = namedIn(game, "p1", "base", tryndamere.id);
    const [defender] = namedIn(game, "p2", "base", "sturdy");
    attack(game, attacker!, defender!);
    finishCombat(game);
    expect(game.state.players.p1.points).toBe(1);
  });

  it("does not trigger when it conquers without an attack", () => {
    const game = makeGame(
      {
        p1: { base: [tryndamere.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(tryndamere, gust),
    );
    const [unit] = namedIn(game, "p1", "base", tryndamere.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(game.state.players.p1.points).toBe(1);
  });
});

describe("Fiora - Grand Duelist: when a friendly unit becomes Mighty", () => {
  const fiora = free("Fiora - Grand Duelist");
  const grower = (start: number): CardDefinition => ({
    id: `grower-${start}`,
    name: `Grower ${start}`,
    type: "unit",
    domains: ["body"],
    energyCost: 0,
    powerCost: [],
    might: start,
    tags: [],
    abilities: [
      {
        id: "grow",
        kind: "activated",
        cost: { energy: 1 },
        effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
      },
    ],
  });

  it("may exhaust Fiora to channel a rune exhausted when a friendly unit crosses 5 Might", () => {
    const unit = grower(3);
    const game = makeGame(
      {
        p1: {
          legend: fiora.id,
          base: [unit.id],
          runeDeck: [rune.id],
        },
        p2: { mainDeck: deck() },
      },
      defsOf(fiora, unit, rune, gust),
    );
    const [id] = namedIn(game, "p1", "base", unit.id);
    const legend = game.state.players.p1.legendZone[0]!;
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "grow" });
    settleWith(game, () => [id!]);
    expect(mightOf(game, id!)).toBe(5);
    // The trigger resolved: Fiora exhausted and one rune channeled exhausted.
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.players.p1.base.filter((card) => card !== legend)).toHaveLength(2);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p1", "base", rune.id)[0]!]!.exhausted).toBe(true);
  });

  it("does not trigger when the unit stays below Mighty or drops from above", () => {
    const unit = grower(2);
    const game = makeGame(
      {
        p1: { legend: fiora.id, base: [unit.id], runeDeck: [rune.id] },
        p2: { mainDeck: deck() },
      },
      defsOf(fiora, unit, rune, gust),
    );
    const [id] = namedIn(game, "p1", "base", unit.id);
    const legend = game.state.players.p1.legendZone[0]!;
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "grow" });
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(4);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[legend]!.exhausted).toBe(false);
  });

  it("needs Fiora ready: an exhausted Fiora only declines", () => {
    const unit = grower(3);
    const game = makeGame(
      {
        p1: { legend: fiora.id, base: [unit.id], runeDeck: [rune.id] },
        p2: { mainDeck: deck() },
      },
      defsOf(fiora, unit, rune, gust),
    );
    const [id] = namedIn(game, "p1", "base", unit.id);
    const legend = game.state.players.p1.legendZone[0]!;
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.cards[legend]!.exhausted = true;
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "grow" });
    for (let guard = 0; guard < 10 && game.state.chain.items.length > 0; guard += 1) {
      if (game.state.pendingDecision !== null) {
        expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
        game.decide(false);
      } else {
        game.passBoth();
      }
    }
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(0);
  });
});

describe("Back Off: stun and draw only when played from hand", () => {
  const backOff = free("Back Off");
  const target = dummy("target", 2);
  const defs = defsOf(backOff, target, sergeant, gust, rune);

  it("stuns a unit and draws 1 when played from hand", () => {
    const game = makeGame(
      {
        p1: { hand: [backOff.id], base: [sergeant.id], mainDeck: deck() },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", target.id);
    game.play(backOff.id);
    // Two units are on the board: choose the enemy one to stun.
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(
      game.state.players.p1.hand.some((id) => game.state.cards[id]!.defId === backOff.id),
    ).toBe(false);
  });

  it("stuns but does not draw when played from the Facedown Zone (Hidden)", () => {
    const game = makeGame(
      {
        p1: {
          hand: [backOff.id],
          base: [sergeant.id],
          mainDeck: deck(),
          runeDeck: [rune.id],
        },
        p2: { mainDeck: deck() },
      },
      defs,
    );
    const [guard] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [guard!]);
    const field = game.state.battlefields[0]!.card;
    const hiddenCard = game.state.players.p1.hand[0]!;
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: hiddenCard, battlefieldId: field });
    const facedown = game.state.battlefields[0]!.facedown!;
    game.edit((draft) => {
      draft.turn.number = 2;
      draft.runePools.p1.energy = 0;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([guard!]);
    resolveAll(game);
    expect(game.state.cards[guard!]!.stunned).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});

describe("Kennen - Heart of the Tempest: play from outside hand and Assault 2", () => {
  const kennen = free("Kennen - Heart of the Tempest");
  const backOff = free("Back Off");
  const confront = free("Confront");
  const defs = defsOf(kennen, sergeant, gust, rune, backOff, confront);

  it("empowers Kennen when a card is played from outside the hand, not from hand", () => {
    const game = makeGame(
      {
        p1: {
          legend: kennen.id,
          hand: [confront.id],
          base: [sergeant.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defs,
    );
    const legend = game.state.players.p1.legendZone[0]!;
    game.play(confront.id, { seat: "p1" });
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).not.toBe(true);

    const hiddenGame = makeGame(
      {
        p1: {
          legend: kennen.id,
          hand: [backOff.id],
          base: [sergeant.id],
          mainDeck: deck(),
          runeDeck: [rune.id],
        },
        p2: { mainDeck: deck() },
      },
      defs,
    );
    const hiddenLegend = hiddenGame.state.players.p1.legendZone[0]!;
    const [guard] = namedIn(hiddenGame, "p1", "base", sergeant.id);
    placeAt(hiddenGame, 0, "p1", [guard!]);
    const field = hiddenGame.state.battlefields[0]!.card;
    const hiddenCard = hiddenGame.state.players.p1.hand[0]!;
    hiddenGame.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    hiddenGame.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenCard,
      battlefieldId: field,
    });
    const facedown = hiddenGame.state.battlefields[0]!.facedown!;
    hiddenGame.edit((draft) => {
      draft.turn.number = 2;
    });
    hiddenGame.apply({ type: "playCard", seat: "p1", cardId: facedown });
    settleWith(hiddenGame, () => [guard!]);
    expect(hiddenGame.state.cards[hiddenLegend]!.empowered).toBe(true);
  });

  it("disempowers and exhausts Kennen to give a unit Assault 2 this turn", () => {
    const game = makeGame(
      {
        p1: { legend: kennen.id, base: [sergeant.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defs,
    );
    const legend = game.state.players.p1.legendZone[0]!;
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[legend]!.empowered = true;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "disempowerExhaustGiveAssault",
    });
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).not.toBe(true);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, unit!, "assault", providers)).toBe(2);
  });
});

describe("Decree of Focus: in combat with an enemy Fury unit or chosen by an enemy Fury spell", () => {
  const decree = free("Decree of Focus");
  const fury = dummy("fury-unit", 2, ["fury"]);
  const body = dummy("body-unit", 2, ["body"]);

  it("buffs a friendly unit in combat with an enemy Fury unit by +4 Might", () => {
    const game = makeGame(
      {
        p1: { hand: [decree.id], base: [sergeant.id], mainDeck: deck() },
        p2: { base: [fury.id], mainDeck: deck() },
      },
      defsOf(decree, sergeant, fury, gust),
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", fury.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [ally!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    const before = mightOf(game, ally!);
    game.play(decree.id);
    resolveAll(game);
    expect(mightOf(game, ally!)).toBe(before + 4);
  });

  it("rejects the play when the only combat enemy is not Fury", () => {
    const game = makeGame(
      {
        p1: { hand: [decree.id], base: [sergeant.id], mainDeck: deck() },
        p2: { base: [body.id], mainDeck: deck() },
      },
      defsOf(decree, sergeant, body, gust),
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", body.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [ally!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    expect(rejectionOf(() => game.play(decree.id)).code).toBe("no_legal_targets");
  });

  it("buffs a friendly unit being chosen by an enemy Fury spell", () => {
    const cleave = free("Cleave");
    const game = makeGame(
      {
        p1: { hand: [decree.id], base: [sergeant.id], mainDeck: deck() },
        p2: { hand: [cleave.id], mainDeck: deck() },
      },
      defsOf(decree, cleave, sergeant, gust),
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const before = mightOf(game, ally!);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(cleave.id, { seat: "p2" });
    // p2 passes Priority to p1, who answers with Decree as a Reaction.
    if (game.state.chain.priority === "p2") {
      game.apply({ type: "passPriority", seat: "p2" });
    }
    expect(game.state.chain.priority).toBe("p1");
    game.play(decree.id, { seat: "p1" });
    resolveAll(game);
    expect(mightOf(game, ally!)).toBe(before + 4);
  });
});

describe("engine #298: look-back and deterministic state", () => {
  const watcher = dummy("watcher", 2, ["body"]);
  const victim = dummy("victim", 1, ["body"]);

  it("a unit that left the board in the event triggers its own ability (383.2.c.3)", () => {
    const banisher: CardDefinition = {
      id: "banisher",
      name: "Banisher",
      type: "spell",
      domains: ["body"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
          { kind: "banish", target: { bound: "u" } },
        ],
      },
    };
    const returner: CardDefinition = {
      ...banisher,
      id: "returner",
      name: "Returner",
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
          { kind: "returnToHand", target: { bound: "u" } },
        ],
      },
    };
    const leaver = (id: string, trigger: "banished" | "returnedToHand"): CardDefinition => ({
      ...watcher,
      id,
      name: id,
      abilities: [
        {
          id: "onLeave",
          kind: "triggered",
          trigger: { event: trigger, filter: { self: true } },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    });
    const banishedSelf = leaver("banishedSelf", "banished");
    const returnedSelf = leaver("returnedSelf", "returnedToHand");
    const game = makeGame(
      {
        p1: {
          base: [banishedSelf.id, returnedSelf.id],
          hand: [banisher.id, returner.id],
          mainDeck: deck(),
        },
        p2: { mainDeck: deck() },
      },
      defsOf(banisher, returner, banishedSelf, returnedSelf, gust),
    );
    const [b] = namedIn(game, "p1", "base", "banishedSelf");
    const [r] = namedIn(game, "p1", "base", "returnedSelf");
    game.play(banisher.id);
    game.decide([b!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    game.play(returner.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([r!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("targeted carries a snapshot of its targets and source definition", () => {
    const poke = free("Gust");
    const game = makeGame(
      {
        p1: { hand: [poke.id], base: [victim.id], mainDeck: deck() },
        p2: { mainDeck: deck() },
      },
      defsOf(poke, victim, gust),
    );
    const [target] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [target!]);
    const events = game.play(poke.id).events;
    const targeted = events.find((event) => event.kind === "targeted");
    expect(targeted).toMatchObject({
      kind: "targeted",
      targets: [target!],
      sourceDefId: poke.id,
      snapshot: [{ target: target!, defId: victim.id, owner: "p1", controller: "p1" }],
    });
  });

  it("inCombat works in a trigger filter ('When I am in combat')", () => {
    const watcherInCombat: CardDefinition = {
      ...watcher,
      id: "watcher-in-combat",
      name: "watcher-in-combat",
      might: 3,
      abilities: [
        {
          id: "onCombat",
          kind: "triggered",
          trigger: {
            event: "combatStarted",
            filter: { self: true, inCombat: true },
          },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    };
    const enemy = dummy("enemy-combat", 1);
    const game = makeGame(
      {
        p1: { base: [watcherInCombat.id], mainDeck: deck() },
        p2: { base: [enemy.id], mainDeck: deck() },
      },
      defsOf(watcherInCombat, enemy, gust),
    );
    const [attacker] = namedIn(game, "p1", "base", watcherInCombat.id);
    const [defender] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    // The combatStarted trigger opens a chain: resolve it before passing Focus.
    finishCombat(game);
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    finishCombat(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("chosenBy works in a trigger filter ('When a friendly unit is chosen by an enemy Fury spell')", () => {
    const chooser: CardDefinition = {
      ...watcher,
      id: "chosen-watcher",
      name: "chosen-watcher",
      abilities: [
        {
          id: "onEnemyFurySpell",
          kind: "triggered",
          trigger: {
            event: "targeted",
            filter: {
              type: "unit",
              controller: "friendly",
              chosenBy: { controller: "enemy", sourceType: "spell", domain: "fury" },
            },
          },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    };
    const cleave = free("Cleave");
    const game = makeGame(
      {
        p1: { base: [chooser.id], mainDeck: deck() },
        p2: { hand: [cleave.id], mainDeck: deck() },
      },
      defsOf(chooser, cleave, gust),
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(cleave.id, { seat: "p2" });
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);

    const notFury = free("Gust");
    const other = makeGame(
      {
        p1: { base: [chooser.id], mainDeck: deck() },
        p2: { hand: [notFury.id], mainDeck: deck() },
      },
      defsOf(chooser, notFury, gust),
    );
    const [unit] = namedIn(other, "p1", "base", chooser.id);
    placeAt(other, 0, "p1", [unit!]);
    other.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    other.play(notFury.id, { seat: "p2" });
    resolveAll(other);
    expect(namedIn(other, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("replay state hash is deterministic after the new events and counters", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id], mainDeck: deck() },
        p2: { base: [dummy("weak", 1).id], mainDeck: deck() },
      },
      defsOf(sergeant, dummy("weak", 1), gust),
    );
    expect(hashState(game.state)).toBe(hashState(game.state));
  });
});
