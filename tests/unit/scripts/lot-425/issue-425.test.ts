import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  getMight,
  hasKeyword,
  hashState,
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  abilitySchema,
  conditionSchema,
  costSchema,
  objectFilterSchema,
} from "@/lib/sim/scripts/schema";
import {
  answer,
  becomeField,
  defsOf,
  field,
  free,
  handToTrash,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "../lot-330/helpers";

const providers = DEFAULT_RULES.effectProviders;

const testSpell: CardDefinition = {
  id: "test-spell",
  name: "Test Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "action" }],
};
const testSpellScript = {
  name: "Test Spell",
  abilities: [],
  effect: { kind: "gainXp", amount: 0 },
};

const bounceSpell: CardDefinition = {
  id: "bounce-test",
  name: "Bounce Test",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "action" }],
};
const bounceScript = {
  name: "Bounce Test",
  abilities: [],
  effect: { kind: "returnToHand", target: { type: "unit" } },
};

const banishSpell: CardDefinition = {
  id: "banish-test",
  name: "Banish Test",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "action" }],
};
const banishScript = {
  name: "Banish Test",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { zone: "hand" }, count: { exact: 1 }, bind: "card" },
      { kind: "banish", target: { bound: "card" } },
    ],
  },
};

const gust = free("Gust");
const sergeant = free("Vanguard Sergeant");
const rune = free("Fury Rune");

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

/** The unit with `defId` at battlefield `index`. */
function unitAt(game: Game, index: 0 | 1, defId: string): CardInstanceId {
  return field(game, index).units.find((id) => game.state.cards[id]?.defId === defId)!;
}

function giveTurn(game: Game, seat: "p1" | "p2") {
  game.edit((draft) => {
    draft.turn.turnPlayer = seat;
    draft.turn.phase = "main";
    draft.chain.priority = seat;
  });
}

/** Ends turns until p1's next Beginning Phase trigger is offered. */
function p1Beginning(game: Game) {
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
}

describe("issue #425: DSL gaps", () => {
  it("accepts the new DSL fields in the schemas", () => {
    expect(
      objectFilterSchema.safeParse({
        type: "unit",
        owner: "friendly",
        atEventLocation: "either",
        sameName: true,
      }).success,
    ).toBe(true);
    expect(objectFilterSchema.safeParse({ owner: "me" }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ atEventLocation: "here" }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ sameName: false }).success).toBe(false);
    expect(
      conditionSchema.safeParse({
        kind: "countCompare",
        left: { type: "rune", controller: "friendly" },
        right: { type: "rune", controller: "enemy" },
        op: "lt",
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "countCompare",
        left: { type: "rune" },
        right: { type: "rune" },
        op: "less",
      }).success,
    ).toBe(false);
    expect(costSchema.safeParse({ disempowerSelf: true }).success).toBe(true);
    expect(
      abilitySchema.safeParse({
        id: "theyMay",
        kind: "triggered",
        actor: "eventPlayer",
        trigger: { event: "cardPlayed" },
        effect: { kind: "gainXp", amount: 1 },
      }).success,
    ).toBe(true);
    expect(
      abilitySchema.safeParse({
        id: "badActor",
        kind: "triggered",
        actor: "controller",
        trigger: { event: "cardPlayed" },
        effect: { kind: "gainXp", amount: 1 },
      }).success,
    ).toBe(false);
  });

  it("registers every card of the lot and marks it Trainer-ready", () => {
    const lot = [
      "Abandoned Hall",
      "Ripper's Bay",
      "Valley of Idols",
      "Akali - Deadly Weapon",
      "Forsaken Baccai",
      "Oasis Raider",
      "Shadow Assassin",
      "Zed - Master of Shadows",
    ];
    for (const name of lot) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Abandoned Hall: when a player plays a spell, they may give a unit they control here +1 Might this turn", () => {
  const hall = free("Abandoned Hall");
  const defs = defsOf(hall, sergeant, testSpell, gust);
  const scripts = [testSpellScript];

  function stage(seat: "p1" | "p2") {
    const other = seat === "p1" ? "p2" : "p1";
    const game = makeGame(
      {
        p1: {
          hand: seat === "p1" ? [testSpell.id] : [],
          base: seat === "p1" ? [sergeant.id, sergeant.id] : [sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          hand: seat === "p2" ? [testSpell.id] : [],
          base: seat === "p2" ? [sergeant.id, sergeant.id] : [sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
      scripts,
    );
    becomeField(game, 0, "Abandoned Hall", other);
    const mine = namedIn(game, seat, "base", sergeant.id);
    const theirs = namedIn(game, other, "base", sergeant.id);
    placeAt(game, 0, other, [mine[0]!, mine[1]!, theirs[0]!]);
    giveTurn(game, seat);
    return { game, mine, theirs, seat };
  }

  it("is registered with an event-player optional trigger", () => {
    expect(CARD_SCRIPTS["Abandoned Hall"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      trigger: { event: "cardPlayed", filter: { type: "spell" } },
    });
  });

  it("the spell's player decides and chooses one of their own units here", () => {
    const { game, mine, theirs } = stage("p2");
    game.play(testSpell.id, { seat: "p2" });
    // 420.4.a: the trigger waits for the spell's resolution before going on the chain.
    expect(game.state.pendingDecision).toBeNull();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...mine].sort());
    expect(optionsOf(game)).not.toContain(theirs[0]);
    game.decide([mine[1]!]);
    resolveAll(game);
    expect(mightOf(game, mine[1]!)).toBe(5);
    expect(mightOf(game, mine[0]!)).toBe(4);
    expect(mightOf(game, theirs[0]!)).toBe(4);
  });

  it("declining leaves every unit unchanged", () => {
    const { game, mine, theirs } = stage("p1");
    game.play(testSpell.id, { seat: "p1" });
    expect(game.state.pendingDecision).toBeNull();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOf(game, mine[0]!)).toBe(4);
    expect(mightOf(game, theirs[0]!)).toBe(4);
  });

  it("never offers an opponent's unit and skips the effect when none exists", () => {
    const game = makeGame(
      {
        p1: { hand: [testSpell.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
      scripts,
    );
    becomeField(game, 0, "Abandoned Hall", "p1");
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    giveTurn(game, "p1");
    game.play(testSpell.id, { seat: "p1" });
    expect(game.state.pendingDecision).toBeNull();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(4);
    expect(game.state.chain.items).toHaveLength(0);
  });
});

describe("Ripper's Bay: when a unit here is returned to a player's hand, that player may pay [1] to channel 1 rune exhausted", () => {
  const bay = free("Ripper's Bay");
  const defs = defsOf(bay, sergeant, bounceSpell, rune, gust);

  function stage(options: { p1Energy?: number; p2Energy?: number; atField?: boolean } = {}) {
    const game = makeGame(
      {
        p1: {
          hand: [bounceSpell.id],
          mainDeck: Array<string>(4).fill(gust.id),
          runeDeck: Array<string>(4).fill(rune.id),
        },
        p2: {
          base: [sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
          runeDeck: Array<string>(4).fill(rune.id),
        },
      },
      defs,
      [bounceScript],
    );
    becomeField(game, 0, "Ripper's Bay", "p1");
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    if (options.atField ?? true) placeAt(game, 0, "p2", [unit!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = options.p1Energy ?? 1;
      draft.runePools.p2.energy = options.p2Energy ?? 1;
    });
    return { game, unit: unit! };
  }

  it("is registered with an event-player optional cost", () => {
    expect(CARD_SCRIPTS["Ripper's Bay"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "returnedToHand", filter: { type: "unit", location: "here" } },
      effect: { kind: "channel", amount: 1, exhausted: true },
    });
  });

  it("the player whose hand received the unit decides, pays and channels for themselves", () => {
    const { game } = stage();
    game.play(bounceSpell.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.runePools.p2.energy).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", rune.id)).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p2", "base", rune.id)[0]!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(0);
  });

  it("declining or being unable to pay does not spend the other player's Energy", () => {
    const declined = stage();
    declined.game.play(bounceSpell.id);
    settle(declined.game);
    expect(declined.game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(declined.game, false);
    resolveAll(declined.game);
    expect(declined.game.state.runePools.p2.energy).toBe(1);
    expect(namedIn(declined.game, "p2", "base", rune.id)).toHaveLength(0);

    const broke = stage({ p2Energy: 0, p1Energy: 3 });
    broke.game.play(bounceSpell.id);
    settle(broke.game);
    expect(broke.game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p2",
      options: [false],
    });
    broke.game.decide(false);
    resolveAll(broke.game);
    expect(broke.game.state.runePools.p1.energy).toBe(3);
    expect(namedIn(broke.game, "p2", "base", rune.id)).toHaveLength(0);
  });

  it("does not trigger when a unit is returned from the Base", () => {
    const { game } = stage({ atField: false });
    game.play(bounceSpell.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(game.state.runePools.p2.energy).toBe(1);
    expect(namedIn(game, "p2", "base", rune.id)).toHaveLength(0);
  });
});

describe("Valley of Idols: when a player plays a unit here, they may pay [1] to Buff it", () => {
  const valley = free("Valley of Idols");
  const defs = defsOf(valley, sergeant, testSpell, gust);

  function stage(seat: "p1" | "p2", energy = 1) {
    const other: "p1" | "p2" = seat === "p1" ? "p2" : "p1";
    const game = makeGame(
      {
        p1: {
          hand: seat === "p1" ? [sergeant.id] : [testSpell.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          hand: seat === "p2" ? [sergeant.id] : [],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
      [testSpellScript],
    );
    becomeField(game, 0, "Valley of Idols", seat);
    game.edit((draft) => {
      draft.runePools[seat].energy = energy;
      draft.runePools[other].energy = 3;
    });
    giveTurn(game, seat);
    return { game, other, seat };
  }

  it("is registered with a cardPlayed here trigger and event-player cost", () => {
    expect(CARD_SCRIPTS["Valley of Idols"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "cardPlayed", filter: { type: "unit" }, here: true },
      effect: { kind: "buff", target: { bound: "it" } },
    });
  });

  it("the unit's player pays [1] and the played unit gets a Buff", () => {
    const { game, other } = stage("p2");
    game.play(sergeant.id, {
      seat: "p2",
      location: { kind: "battlefield", id: field(game, 0).card },
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    resolveAll(game);
    const unit = unitAt(game, 0, sergeant.id);
    expect(game.state.cards[unit]!.counters?.buff).toBe(1);
    expect(game.state.runePools.p2.energy).toBe(0);
    expect(game.state.runePools[other].energy).toBe(3);
  });

  it("declining or lacking Energy leaves the unit without a Buff", () => {
    const declined = stage("p1");
    declined.game.play(sergeant.id, {
      seat: "p1",
      location: { kind: "battlefield", id: field(declined.game, 0).card },
    });
    expect(declined.game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(declined.game, false);
    resolveAll(declined.game);
    expect(declined.game.state.cards[unitAt(declined.game, 0, sergeant.id)]!.counters?.buff).toBe(
      undefined,
    );

    const broke = stage("p1", 0);
    broke.game.play(sergeant.id, {
      seat: "p1",
      location: { kind: "battlefield", id: field(broke.game, 0).card },
    });
    expect(broke.game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    broke.game.decide(false);
    resolveAll(broke.game);
    expect(broke.game.state.cards[unitAt(broke.game, 0, sergeant.id)]!.counters?.buff).toBe(
      undefined,
    );
  });

  it("does not trigger for a unit played to the Base, elsewhere, or for a spell", () => {
    const base = stage("p1");
    base.game.play(sergeant.id, { seat: "p1", location: { kind: "base", seat: "p1" } });
    expect(base.game.state.pendingDecision).toBeNull();
    resolveAll(base.game);

    const elsewhere = stage("p1");
    elsewhere.game.edit((draft) => {
      draft.cards[draft.battlefields[1]!.card]!.controller = "p1";
      draft.battlefields[1]!.controller = "p1";
    });
    elsewhere.game.play(sergeant.id, {
      seat: "p1",
      location: { kind: "battlefield", id: field(elsewhere.game, 1).card },
    });
    expect(elsewhere.game.state.pendingDecision).toBeNull();
    resolveAll(elsewhere.game);

    const spell = stage("p2");
    giveTurn(spell.game, "p1");
    spell.game.play(testSpell.id, { seat: "p1" });
    expect(spell.game.state.pendingDecision).toBeNull();
    resolveAll(spell.game);
  });
});

describe("Akali - Deadly Weapon: when I move, you may deal 1 (2 if Empowered) to a unit at a battlefield I moved to or from", () => {
  const akali = free("Akali - Deadly Weapon");
  const defs = defsOf(akali, sergeant, rune, gust);

  function stage(start: "base" | "battlefield0", empowered = false) {
    const game = makeGame(
      {
        p1: { base: [akali.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", akali.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    if (start === "battlefield0") placeAt(game, 0, "p1", [self!]);
    if (empowered) {
      game.edit((draft) => {
        draft.cards[self!]!.empowered = true;
      });
    }
    return { game, self: self!, ally: ally!, enemy: enemy! };
  }

  function move(
    game: Game,
    self: CardInstanceId,
    destination: "base" | "battlefield0" | "battlefield1",
  ) {
    const to =
      destination === "base"
        ? ({ kind: "base", seat: "p1" } as const)
        : destination === "battlefield0"
          ? ({ kind: "battlefield", id: field(game, 0).card } as const)
          : ({ kind: "battlefield", id: field(game, 1).card } as const);
    game.apply({ type: "standardMove", seat: "p1", unitIds: [self], destination: to });
  }

  it("is registered with the move trigger, Empower and Empowered +1 Might", () => {
    expect(CARD_SCRIPTS["Akali - Deadly Weapon"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield", atEventLocation: "either" },
            count: { exact: 1 },
          },
          { kind: "if", condition: { kind: "sourceEmpowered" } },
        ],
      },
    });
    expect(CARD_SCRIPTS["Akali - Deadly Weapon"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 2, power: ["fury"] } },
      { id: "empowered", ability: { kind: "passive" } },
    ]);
  });

  it("deals 1 to a unit at the battlefield it moved to, and only offers units there", () => {
    const { game, self, enemy, ally } = stage("base");
    placeAt(game, 0, "p2", [enemy]);
    // A unit at the other battlefield is not a legal target.
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ally);
      draft.battlefields[1]!.units.push(ally);
    });
    move(game, self, "battlefield0");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect(options).toContain(enemy);
    expect(options).toContain(self);
    expect(options).not.toContain(ally);
    game.decide([enemy]);
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(1);
  });

  it("deals 2 when Akali is Empowered", () => {
    const { game, self, enemy } = stage("base", true);
    placeAt(game, 0, "p2", [enemy]);
    move(game, self, "battlefield0");
    answer(game, true);
    settle(game);
    game.decide([enemy]);
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(2);
    expect(mightOf(game, self)).toBe(4);
  });

  it("also deals to a unit at the battlefield it moved from, not one at its new Base", () => {
    const { game, self, enemy, ally } = stage("battlefield0");
    placeAt(game, 0, "p1", [enemy]);
    move(game, self, "base");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    settle(game);
    // Only the enemy at the origin is a legal choice, so it is chosen at once.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(1);
    expect(game.state.cards[ally]!.damage).toBe(0);
  });

  it("declining does not deal damage", () => {
    const { game, self, enemy } = stage("base");
    placeAt(game, 0, "p2", [enemy]);
    move(game, self, "battlefield0");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.cards[enemy]!.damage).toBe(0);
  });
});

describe("Forsaken Baccai and Oasis Raider: fewer runes than an opponent at the start of your Beginning Phase", () => {
  const baccai = free("Forsaken Baccai");
  const raider = free("Oasis Raider");

  function run(card: CardDefinition, mine: number, theirs: number) {
    const defs = defsOf(card, rune, gust);
    const game = makeGame(
      {
        p1: {
          base: [card.id],
          runes: Array<string>(mine).fill(rune.id),
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          runes: Array<string>(theirs).fill(rune.id),
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", card.id);
    p1Beginning(game);
    return { game, unit: unit! };
  }

  it("Forsaken Baccai gains +1 Might this turn only with fewer runes than the opponent", () => {
    expect(CARD_SCRIPTS["Forsaken Baccai"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: { kind: "countCompare", op: "lt" },
      },
    });
    const fewer = run(baccai, 1, 2);
    expect(mightOf(fewer.game, fewer.unit)).toBe(3);
    const equal = run(baccai, 2, 2);
    expect(mightOf(equal.game, equal.unit)).toBe(2);
    const more = run(baccai, 3, 2);
    expect(mightOf(more.game, more.unit)).toBe(2);
  });

  it("Oasis Raider gains +2 Might and Ganking this turn only with fewer runes than the opponent", () => {
    expect(CARD_SCRIPTS["Oasis Raider"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: { kind: "countCompare", op: "lt" },
      },
    });
    const fewer = run(raider, 1, 2);
    expect(mightOf(fewer.game, fewer.unit)).toBe(6);
    expect(hasKeyword(fewer.game.state, fewer.game.defs, fewer.unit, "ganking", providers)).toBe(
      true,
    );
    const equal = run(raider, 2, 2);
    expect(mightOf(equal.game, equal.unit)).toBe(4);
    expect(hasKeyword(equal.game.state, equal.game.defs, equal.unit, "ganking", providers)).toBe(
      false,
    );
  });
});

describe("Shadow Assassin: I enter ready if you have a card with my name in your trash", () => {
  const assassin = free("Shadow Assassin");
  const defs = defsOf(assassin, gust);

  function play(trash: "none" | "sameName" | "other" | "opponentSameName") {
    const game = makeGame(
      {
        p1: {
          hand:
            trash === "sameName"
              ? [assassin.id, assassin.id]
              : trash === "other"
                ? [assassin.id, gust.id]
                : [assassin.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          hand: trash === "opponentSameName" ? [assassin.id] : [],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    if (trash === "sameName") {
      const [, copy] = namedIn(game, "p1", "hand", assassin.id);
      handToTrash(game, copy!, "p1");
    } else if (trash === "other") {
      const [copy] = namedIn(game, "p1", "hand", gust.id);
      handToTrash(game, copy!, "p1");
    } else if (trash === "opponentSameName") {
      const [copy] = namedIn(game, "p2", "hand", assassin.id);
      handToTrash(game, copy!, "p2");
    }
    game.play(assassin.id);
    resolveAll(game);
    const [entered] = namedIn(game, "p1", "base", assassin.id);
    return { game, entered: entered! };
  }

  it("is registered with a same-name trash replacement", () => {
    expect(CARD_SCRIPTS["Shadow Assassin"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { zone: "trash", controller: "friendly", sameName: true },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters ready with a card of the same name in your trash", () => {
    const { game, entered } = play("sameName");
    expect(game.state.cards[entered]!.exhausted).toBe(false);
  });

  it("enters exhausted with no card, another name, or the same name only in the opponent's trash", () => {
    const none = play("none");
    expect(none.game.state.cards[none.entered]!.exhausted).toBe(true);
    const other = play("other");
    expect(other.game.state.cards[other.entered]!.exhausted).toBe(true);
    const opponent = play("opponentSameName");
    expect(opponent.game.state.cards[opponent.entered]!.exhausted).toBe(true);
  });
});

describe("Zed - Master of Shadows: when you banish a card you own, empower me", () => {
  const zed = free("Zed - Master of Shadows");
  const defs = defsOf(zed, sergeant, banishSpell, gust);

  function stage(castSeat: "p1" | "p2", targetSeat: "p1" | "p2") {
    const game = makeGame(
      {
        p1: {
          legend: zed.id,
          hand: [
            ...(castSeat === "p1" ? [banishSpell.id] : []),
            ...(targetSeat === "p1" ? [gust.id] : []),
          ],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          hand: [
            ...(castSeat === "p2" ? [banishSpell.id] : []),
            ...(targetSeat === "p2" ? [gust.id] : []),
          ],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
      [banishScript],
    );
    const [legend] = namedIn(game, "p1", "legendZone", zed.id);
    const [target] = namedIn(game, targetSeat, "hand", gust.id);
    giveTurn(game, castSeat);
    return { game, legend: legend!, target: target! };
  }

  it("is registered with the banish trigger and the Disempower/Exhaust activated ability", () => {
    expect(CARD_SCRIPTS["Zed - Master of Shadows"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "banished", player: "you", filter: { owner: "friendly" } },
      effect: { kind: "empower", target: "self" },
    });
    expect(CARD_SCRIPTS["Zed - Master of Shadows"]!.abilities[1]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    });
  });

  it("empowers Zed when you banish a card you own", () => {
    const { game, legend } = stage("p1", "p1");
    game.play(banishSpell.id, { seat: "p1" });
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBe(true);
    expect(namedIn(game, "p1", "banishment", gust.id)).toHaveLength(1);
  });

  it("does not trigger when an opponent banishes your card or you banish theirs", () => {
    const opponentBanishesMine = stage("p2", "p1");
    opponentBanishesMine.game.play(banishSpell.id, { seat: "p2" });
    resolveAll(opponentBanishesMine.game);
    expect(
      opponentBanishesMine.game.state.cards[opponentBanishesMine.legend]!.empowered,
    ).toBeUndefined();

    const iBanishTheirs = stage("p1", "p2");
    iBanishTheirs.game.play(banishSpell.id, { seat: "p1" });
    resolveAll(iBanishTheirs.game);
    expect(iBanishTheirs.game.state.cards[iBanishTheirs.legend]!.empowered).toBeUndefined();
  });

  it("activates [Action] Disempower me, Exhaust: Discard 1, then draw 1", () => {
    const { game, legend } = stage("p1", "p1");
    game.edit((draft) => {
      draft.cards[legend]!.empowered = true;
    });
    const [handCard] = namedIn(game, "p1", "hand", gust.id);
    const handBefore = namedIn(game, "p1", "hand", gust.id).length;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "disempowerDiscardDraw",
    });
    settle(game);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([handCard!]);
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBeUndefined();
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(handBefore - 1 + 1);
  });

  it("rejects the activated ability when Zed is not Empowered", () => {
    const { game, legend } = stage("p1", "p1");
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "disempowerDiscardDraw",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});

describe("issue #425: purity, determinism and projection", () => {
  it("replays the same steps deterministically and keeps hidden hands hidden", () => {
    const zed = free("Zed - Master of Shadows");
    const defs = defsOf(zed, sergeant, banishSpell, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            legend: zed.id,
            hand: [banishSpell.id, gust.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
          p2: { hand: [gust.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
        [banishScript],
      );
      const [ownCard] = namedIn(game, "p1", "hand", gust.id);
      game.play(banishSpell.id, { seat: "p1" });
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
      game.decide([ownCard!]);
      resolveAll(game);
      const view = projectState(game.state, "p1");
      const handHandle = view.players.p2.hand[0]!;
      expect(view.cards[handHandle]!.defId).toBe(HIDDEN_DEF_ID);
      for (const id of game.state.players.p2.hand) expect(view.cards[id]).toBeUndefined();
      expect(namedIn(game, "p1", "banishment", gust.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
