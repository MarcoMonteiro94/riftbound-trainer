import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { STARTER_DECKS } from "@/lib/sim/cards/decks/starters";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  legalIntents,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { ALTAR_TO_UNITY } from "@/lib/sim/scripts/cards/altar-to-unity";
import { ANNIE_FIERY } from "@/lib/sim/scripts/cards/annie-fiery";
import { GROVE_OF_THE_GOD_WILLOW } from "@/lib/sim/scripts/cards/grove-of-the-god-willow";
import { NAVORI_FIGHTING_PIT } from "@/lib/sim/scripts/cards/navori-fighting-pit";
import { TRIFARIAN_WAR_CAMP } from "@/lib/sim/scripts/cards/trifarian-war-camp";
import { VOID_GATE } from "@/lib/sim/scripts/cards/void-gate";
import { WINDSWEPT_HILLOCK } from "@/lib/sim/scripts/cards/windswept-hillock";
import { scenario } from "./harness";

/**
 * Starter lot #105: the six battlefields of the starters. The printed text is the catalog's;
 * the scenarios use the real intents. The Hold Triggers fire in the Beginning Phase of the
 * holder's turn (`endTurn` into it); the passives are read through the engine's effect
 * providers; the damage sources (a spell, an ability) are test-local scripts, since the real
 * ones belong to other lots.
 */
const LOT = [
  VOID_GATE,
  WINDSWEPT_HILLOCK,
  GROVE_OF_THE_GOD_WILLOW,
  TRIFARIAN_WAR_CAMP,
  ALTAR_TO_UNITY,
  NAVORI_FIGHTING_PIT,
];
const NAMES = LOT.map(({ name }) => name);

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const fieldDefs = Object.fromEntries(NAMES.map((name) => [name, def(name)]));
const fiery = def("Annie - Fiery");
const sergeant = def("Vanguard Sergeant"); // an unscripted unit, Might 4
const filler = def("Gust"); // fills the Main Decks
const recruit = TOKEN_DEFINITIONS["token:Recruit"]!;

const AT_BATTLEFIELD = { type: "unit", location: "battlefield" } as const;
const spell = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
const pinger: CardDefinition = {
  id: "pinger",
  name: "pinger",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};
// A unit that survives the damage of these scenarios.
const tank: CardDefinition = { ...pinger, id: "tank", name: "tank", might: 9 };
const defs = {
  ...Object.fromEntries(
    [...Object.values(fieldDefs), fiery, sergeant, filler].map((c) => [c.id, c]),
  ),
  [recruit.id]: recruit,
  bolt: spell("bolt"),
  ward: spell("ward"),
  volley: spell("volley"),
  pinger,
  tank,
};
const scripts = [
  ...BASIC_RUNE_SCRIPTS,
  ...LOT,
  ANNIE_FIERY,
  // "Deal 2 to a unit at a battlefield."
  {
    name: "bolt",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: AT_BATTLEFIELD, count: { exact: 1 }, bind: "t" },
        { kind: "deal", target: { bound: "t" }, amount: 2 },
      ],
    },
  },
  // "Prevent the next 2 damage to a unit this turn."
  {
    name: "ward",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" },
        { kind: "prevent", target: { bound: "t" }, amount: 2 },
      ],
    },
  },
  // "Deal 6 split among any number of units at battlefields."
  {
    name: "volley",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "split", filter: AT_BATTLEFIELD, total: 6, upTo: 6, bind: "t" },
        { kind: "deal", split: { bound: "t" } },
      ],
    },
  },
  // "[Exhaust]: Deal 2 to a unit at a battlefield."
  {
    name: "pinger",
    abilities: [
      {
        id: "ping",
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: AT_BATTLEFIELD, count: { exact: 1 }, bind: "t" },
            { kind: "deal", target: { bound: "t" }, amount: 2 },
          ],
        },
      },
    ],
  },
];

const providers = DEFAULT_RULES.effectProviders;
type Game = ReturnType<typeof makeGame>;
const makeGame = (setup: Parameters<typeof scenario>[0]) =>
  scenario(
    {
      p1: { mainDeck: Array<string>(6).fill(filler.id), ...setup.p1 },
      p2: { mainDeck: Array<string>(6).fill(filler.id), ...setup.p2 },
    },
    defs,
    scripts,
  );
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;
const idOf = (game: Game, defId: string, nth = 0) =>
  Object.values(game.state.cards).filter((card) => card.defId === defId)[nth]!.id;
const zoneOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash", defId?: string) =>
  game.state.players[seat][zone].filter(
    (id) => defId === undefined || game.state.cards[id]!.defId === defId,
  );
const field = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

/** Turns battlefield `index` into the printed card `name`. */
function become(game: Game, index: 0 | 1, name: string) {
  const card = field(game, index).card;
  game.edit((draft) => {
    draft.cards[card]!.defId = fieldDefs[name]!.id;
  });
}
function control(game: Game, index: 0 | 1, seat: Seat | null) {
  game.edit((draft) => {
    draft.battlefields[index]!.controller = seat;
  });
}
function place(game: Game, id: CardInstanceId, index: 0 | 1 | "base") {
  game.edit((draft) => {
    if (index === "base") moveCard(draft, id, { zone: "base", seat: draft.cards[id]!.controller });
    else moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
}

/** Passes Priority until the Chain is empty or a player has to answer a decision. */
function settle(game: Game) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("are the battlefields of both starters, and make toCardDefinition carry one ability each", () => {
    const printed = STARTER_DECKS.flatMap((deck) => deck.battlefields).sort();
    expect(printed).toEqual([...NAMES].sort());
    for (const name of NAMES) {
      const definition = toCardDefinition(findCatalogCard(name)!);
      expect(definition.abilities, name).toHaveLength(1);
    }
  });
});

/* ---------------------------------------------------------------- */
/*  Passives: Trifarian War Camp, Windswept Hillock, Void Gate       */
/* ---------------------------------------------------------------- */

describe("Trifarian War Camp: Units here have +1 Might.", () => {
  function camp() {
    const game = makeGame({
      p1: { base: [sergeant.id, sergeant.id] },
      p2: { base: [sergeant.id] },
    });
    become(game, 0, "Trifarian War Camp");
    return game;
  }

  it("gives +1 Might to the units of both players here, and to none elsewhere", () => {
    const game = camp();
    const [mine, home] = [0, 1].map((n) => idOf(game, sergeant.id, n));
    const theirs = zoneOf(game, "p2", "base")[0]!;
    expect(mightOf(game, mine!)).toBe(4);
    place(game, mine!, 0);
    place(game, theirs, 0);
    expect(mightOf(game, mine!)).toBe(5);
    expect(mightOf(game, theirs)).toBe(5);
    expect(mightOf(game, home!)).toBe(4);
  });

  it("does not reach the other battlefield", () => {
    const game = camp();
    const mine = idOf(game, sergeant.id);
    place(game, mine, 1);
    expect(mightOf(game, mine)).toBe(4);
  });

  it("turns on when a unit arrives and off when it leaves", () => {
    const game = camp();
    const mine = idOf(game, sergeant.id);
    place(game, mine, 0);
    expect(mightOf(game, mine)).toBe(5);
    place(game, mine, "base");
    expect(mightOf(game, mine)).toBe(4);
    place(game, mine, 0);
    expect(mightOf(game, mine)).toBe(5);
  });

  it("holds whoever controls the battlefield, or nobody: control only decides who owns the ability (1601–1611)", () => {
    const game = camp();
    const mine = idOf(game, sergeant.id);
    place(game, mine, 0);
    for (const seat of [null, "p1", "p2"] as const) {
      control(game, 0, seat);
      expect(mightOf(game, mine), String(seat)).toBe(5);
    }
  });

  it("is not there when the battlefield is another card", () => {
    const game = camp();
    become(game, 0, "Grove of the God-Willow");
    const mine = idOf(game, sergeant.id);
    place(game, mine, 0);
    expect(mightOf(game, mine)).toBe(4);
  });
});

describe("Windswept Hillock: Units here have [Ganking].", () => {
  function hillock() {
    const game = makeGame({
      p1: { base: [sergeant.id, sergeant.id] },
      p2: { base: [sergeant.id] },
    });
    become(game, 0, "Windswept Hillock");
    return game;
  }
  const move = (game: Game, seat: Seat, unit: CardInstanceId, to: 0 | 1): IntentInput => ({
    type: "standardMove",
    seat,
    unitIds: [unit],
    destination: { kind: "battlefield", id: field(game, to).card },
  });
  const rejection = (game: Game, intent: IntentInput) => {
    try {
      game.apply(intent);
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
  };

  it("gives [Ganking] to the units here, of both players, and to none elsewhere", () => {
    const game = hillock();
    const [mine, home] = [0, 1].map((n) => idOf(game, sergeant.id, n));
    const theirs = zoneOf(game, "p2", "base")[0]!;
    const ganking = (id: CardInstanceId) =>
      keywordsOf(game.state, game.defs, id, providers).some((keyword) => keyword.id === "ganking");
    place(game, mine!, 0);
    place(game, theirs, 0);
    expect(ganking(mine!)).toBe(true);
    expect(ganking(theirs)).toBe(true);
    expect(ganking(home!)).toBe(false);
    place(game, mine!, "base");
    expect(ganking(mine!)).toBe(false);
  });

  it("lets a unit here make a standardMove to the other battlefield", () => {
    const game = hillock();
    const unit = idOf(game, sergeant.id);
    place(game, unit, 0);
    const intent = move(game, "p1", unit, 1);
    expect(legalIntents(game.state, "p1", game.defs)).toContainEqual(intent);
    game.apply(intent);
    expect(field(game, 1).units).toEqual([unit]);
    expect(field(game, 0).units).toEqual([]);
  });

  it("rejects the same move for a unit at a battlefield that is not the Hillock", () => {
    const game = hillock();
    const unit = idOf(game, sergeant.id);
    place(game, unit, 1);
    const intent = move(game, "p1", unit, 0);
    expect(rejection(game, intent)).toBe("invalid_location");
    expect(legalIntents(game.state, "p1", game.defs)).not.toContainEqual(intent);
    expect(field(game, 1).units).toEqual([unit]);
  });

  it("rejects a unit that left the Hillock: the keyword is gone with the location", () => {
    const game = hillock();
    const unit = idOf(game, sergeant.id);
    place(game, unit, 0);
    place(game, unit, 1);
    expect(rejection(game, move(game, "p1", unit, 0))).toBe("invalid_location");
  });

  it("does not change the move from the Base: any unit still goes Base → battlefield", () => {
    const game = hillock();
    const unit = idOf(game, sergeant.id);
    game.apply(move(game, "p1", unit, 1));
    expect(field(game, 1).units).toEqual([unit]);
  });
});

describe("Void Gate: Spells and abilities affecting units here each deal 1 Bonus Damage.", () => {
  function gate(setup: Parameters<typeof scenario>[0] = {}) {
    const game = makeGame({
      ...setup,
      p1: { hand: ["bolt"], base: [sergeant.id], ...setup.p1 },
      p2: { base: [tank.id], ...setup.p2 },
    });
    become(game, 0, "Void Gate");
    return game;
  }
  const cast = (game: Game, defId: string, answers: unknown[] = []) => {
    game.play(defId);
    for (const answer of answers) game.decide(answer);
    game.passBoth();
  };

  it("makes a spell deal 1 more to a unit here, whoever the unit's or the spell's", () => {
    const game = gate();
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    cast(game, "bolt");
    expect(damageOf(game, theirs)).toBe(3);
  });

  it("makes it deal 1 more to a friendly unit here too (it affects units, not the enemy)", () => {
    const game = gate();
    const mine = idOf(game, sergeant.id);
    place(game, mine, 0);
    cast(game, "bolt");
    expect(damageOf(game, mine)).toBe(3);
  });

  it("gives the opponent's spells the same bonus", () => {
    const game = gate({ p1: { base: [sergeant.id] }, p2: { hand: ["bolt"] } });
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const mine = idOf(game, sergeant.id);
    place(game, mine, 0);
    cast(game, "bolt");
    expect(damageOf(game, mine)).toBe(3);
  });

  it("adds nothing to a unit elsewhere: a Base, or the other battlefield", () => {
    const game = gate();
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 1);
    cast(game, "bolt");
    expect(damageOf(game, theirs)).toBe(2);
  });

  it("applies to abilities too, not only spells", () => {
    const game = gate({ p1: { hand: [], base: [pinger.id] } });
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: idOf(game, pinger.id),
      abilityId: "ping",
    });
    game.passBoth();
    expect(damageOf(game, theirs)).toBe(3);
  });

  it("is summed with the player's Bonus Damage and applied once (714): Annie - Fiery makes 2 + 1 + 1", () => {
    const game = gate({ p1: { base: [sergeant.id, fiery.id] } });
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    cast(game, "bolt");
    expect(damageOf(game, theirs)).toBe(4);
  });

  it("counts in the amount a Prevent reduces (715.4.a): 4 damage, 2 prevented, 2 taken", () => {
    const game = gate({ p1: { hand: ["ward", "bolt"] } });
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    cast(game, "ward", [[theirs]]);
    cast(game, "bolt");
    // Without the Void Gate: 2 damage, all prevented, none taken. With it: 3, 1 taken.
    expect(damageOf(game, theirs)).toBe(1);
  });

  it("does not raise a Deal that deals nothing (715.4) and does not touch Combat Damage", () => {
    const game = gate({ p1: { base: [sergeant.id] }, p2: { base: [sergeant.id] } });
    const [attacker] = zoneOf(game, "p1", "base");
    const defender = zoneOf(game, "p2", "base")[0]!;
    place(game, defender, 0);
    control(game, 0, "p2");
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    // Might 4 vs Might 4: lethal to each, 4 each, not 5.
    expect(game.state.cards[attacker!]).toBeUndefined();
    expect(game.state.cards[defender]).toBeUndefined();
  });

  it("a split Deal takes no per-unit Bonus Damage (715.3): the division is dealt as chosen", () => {
    const game = gate({ p1: { hand: ["volley"] } });
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    game.play("volley");
    game.decide([theirs]);
    settle(game);
    expect(damageOf(game, theirs)).toBe(6);
  });

  it("turns off with the battlefield: the same spell on the same unit deals 2 on another card", () => {
    const game = gate();
    become(game, 0, "Grove of the God-Willow");
    const theirs = zoneOf(game, "p2", "base")[0]!;
    place(game, theirs, 0);
    cast(game, "bolt");
    expect(damageOf(game, theirs)).toBe(2);
  });
});

/* ---------------------------------------------------------------- */
/*  Hold Triggers: Grove, Altar to Unity, Navori Fighting Pit        */
/* ---------------------------------------------------------------- */

/**
 * `holder` controls battlefield 0 (the printed `name`) with `units` (of each player, the
 * holder's ones at the battlefield), and the turn of `turnOf` begins: its Beginning Phase is
 * where a Hold scores (383.4.d), and only for the Turn Player. `before` is the state of both
 * players right before that turn starts; `drawn` is what the Draw Phase of `turnOf` gives.
 */
function hold(
  name: string,
  {
    holder = "p1" as Seat,
    owner = "p1" as Seat,
    units = 1,
    enemies = 0,
    turnOf = "p1" as Seat,
  } = {},
) {
  const game = makeGame({
    p1: { base: Array<string>(units).fill(sergeant.id) },
    p2: { base: Array<string>(Math.max(units, enemies)).fill(sergeant.id) },
  });
  become(game, 0, name);
  game.edit((draft) => {
    draft.battlefields[0]!.owner = owner;
    draft.battlefields[0]!.controller = holder;
    draft.cards[draft.battlefields[0]!.card]!.owner = owner;
    draft.cards[draft.battlefields[0]!.card]!.controller = holder;
  });
  for (const id of zoneOf(game, holder, "base")) place(game, id, 0);
  const other = holder === "p1" ? "p2" : "p1";
  for (const id of zoneOf(game, other, "base").slice(0, enemies)) place(game, id, 0);
  // Pass the turns until the one before `turnOf`'s: it is p1's turn now.
  if (turnOf === "p1") {
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
  }
  const snapshot = (seat: Seat) => ({
    hand: game.state.players[seat].hand.length,
    points: game.state.players[seat].points,
    recruits: zoneOf(game, seat, "base", recruit.id).length,
  });
  const before = {
    p1: snapshot("p1"),
    p2: snapshot("p2"),
    mights: Object.fromEntries(field(game, 0).units.map((id) => [id, mightOf(game, id)])),
  };
  game.apply({ type: "endTurn", seat: turnOf === "p1" ? "p2" : "p1" });
  settle(game);
  expect(game.state.turn.turnPlayer).toBe(turnOf);
  return { game, before };
}
/** Cards drawn beyond the Draw Phase of the Turn Player (1). */
const extraCards = (game: Game, seat: Seat, before: number) =>
  game.state.players[seat].hand.length - before - (game.state.turn.turnPlayer === seat ? 1 : 0);

describe("Grove of the God-Willow: When you hold here, draw 1.", () => {
  it("draws 1 for the player who holds it, when it scores the Hold", () => {
    const { game, before } = hold("Grove of the God-Willow");
    expect(game.state.players.p1.points).toBeGreaterThan(before.p1.points);
    expect(extraCards(game, "p1", before.p1.hand)).toBe(1);
    expect(extraCards(game, "p2", before.p2.hand)).toBe(0);
  });

  it("draws for the holder, not for the owner, when the battlefield was taken", () => {
    const { game, before } = hold("Grove of the God-Willow", { holder: "p2", turnOf: "p2" });
    expect(extraCards(game, "p2", before.p2.hand)).toBe(1);
    expect(extraCards(game, "p1", before.p1.hand)).toBe(0);
  });

  it("does not draw on the turn of the player who does not hold it (nothing scores)", () => {
    const { game, before } = hold("Grove of the God-Willow", { holder: "p2", turnOf: "p1" });
    expect(game.state.players.p2.points).toBe(before.p2.points);
    expect(extraCards(game, "p1", before.p1.hand)).toBe(0);
    expect(extraCards(game, "p2", before.p2.hand)).toBe(0);
  });

  it("does not draw when the battlefield is Conquered: that is no Hold", () => {
    const game = makeGame({ p1: { base: [sergeant.id] } });
    become(game, 0, "Grove of the God-Willow");
    const unit = idOf(game, sergeant.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    settle(game);
    expect(field(game, 0).controller).toBe("p1");
    expect(game.state.players.p1.points).toBe(1);
    expect(zoneOf(game, "p1", "hand")).toHaveLength(0);
  });

  it("does not draw for a Hold at the other battlefield", () => {
    const { game, before } = hold("Trifarian War Camp");
    expect(extraCards(game, "p1", before.p1.hand)).toBe(0);
  });

  it("replays to the same state", () => {
    const a = hold("Grove of the God-Willow").game;
    const b = hold("Grove of the God-Willow").game;
    expect(hashState(a.state)).toBe(hashState(b.state));
  });
});

describe("Altar to Unity: When you hold here, play a 1 Might Recruit unit token in your base.", () => {
  const recruits = (game: Game, seat: Seat) => zoneOf(game, seat, "base", recruit.id);

  it("plays a 1 Might Recruit in the Base of the player who holds it", () => {
    const { game } = hold("Altar to Unity");
    const [token] = recruits(game, "p1");
    expect(recruits(game, "p1")).toHaveLength(1);
    expect(recruits(game, "p2")).toHaveLength(0);
    // 137.2: a unit comes into play exhausted.
    expect(game.state.cards[token!]!.exhausted).toBe(true);
    expect(mightOf(game, token!)).toBe(1);
  });

  it("puts the token in the holder's Base, not the owner's, when the battlefield was taken", () => {
    const { game } = hold("Altar to Unity", { holder: "p2", turnOf: "p2" });
    expect(recruits(game, "p2")).toHaveLength(1);
    expect(recruits(game, "p1")).toHaveLength(0);
  });

  it("plays nothing on the turn of the player who does not hold it", () => {
    // p2's own Hold, on its turn before this one, is not what this is about: compare with then.
    const { game, before } = hold("Altar to Unity", { holder: "p2", turnOf: "p1" });
    expect(recruits(game, "p1")).toHaveLength(0);
    expect(recruits(game, "p2")).toHaveLength(before.p2.recruits);
  });

  it("plays nothing when the battlefield is Conquered", () => {
    const game = makeGame({ p1: { base: [sergeant.id] } });
    become(game, 0, "Altar to Unity");
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [idOf(game, sergeant.id)],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    settle(game);
    expect(recruits(game, "p1")).toHaveLength(0);
  });
});

describe("Navori Fighting Pit: When you hold here, buff a unit here.", () => {
  const buffed = (game: Game, id: CardInstanceId) => mightOf(game, id) - 4;

  it("asks which unit when there are 2+ and buffs only that one (+1 Might)", () => {
    const { game } = hold("Navori Fighting Pit", { units: 2 });
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = decision.options as readonly CardInstanceId[];
    expect(options).toHaveLength(2);
    game.decide([options[1]]);
    settle(game);
    expect(buffed(game, options[0]!)).toBe(0);
    expect(buffed(game, options[1]!)).toBe(1);
  });

  it("takes the only unit without asking", () => {
    const { game } = hold("Navori Fighting Pit", { units: 1 });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    const [unit] = field(game, 0).units;
    expect(buffed(game, unit!)).toBe(1);
  });

  it("may buff an enemy unit here: the text says a unit, not a friendly one", () => {
    const { game, before } = hold("Navori Fighting Pit", { units: 1, enemies: 1 });
    const options = game.state.pendingDecision!.options as readonly CardInstanceId[];
    expect(options).toHaveLength(2);
    const enemy = options.find((id) => game.state.cards[id]!.controller === "p2")!;
    game.decide([enemy]);
    settle(game);
    expect(mightOf(game, enemy)).toBe(before.mights[enemy]! + 1);
    const friend = options.find((id) => id !== enemy)!;
    expect(mightOf(game, friend)).toBe(before.mights[friend]);
  });

  it("does nothing, and does not stop the game, with no unit here", () => {
    const { game, before } = hold("Navori Fighting Pit", { units: 0 });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.players.p1.points).toBeGreaterThanOrEqual(before.p1.points);
  });

  it("buffs nothing on the turn of the player who does not hold it", () => {
    const { game, before } = hold("Navori Fighting Pit", { holder: "p2", turnOf: "p1", units: 1 });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    for (const unit of field(game, 0).units) expect(mightOf(game, unit)).toBe(before.mights[unit]);
  });

  it("a unit that already has a Buff gets no other (427.1.b.1)", () => {
    const { game } = hold("Navori Fighting Pit", { units: 1 });
    settle(game);
    const [unit] = field(game, 0).units;
    expect(buffed(game, unit!)).toBe(1);
    // The next Hold finds the unit buffed already.
    game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
    settle(game);
    game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
    settle(game);
    expect(buffed(game, unit!)).toBe(1);
  });
});
