import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { ANNIE_DARK_CHILD } from "@/lib/sim/scripts/cards/annie-dark-child";
import { ANNIE_STUBBORN } from "@/lib/sim/scripts/cards/annie-stubborn";
import { CRACKSHOT_CORSAIR } from "@/lib/sim/scripts/cards/crackshot-corsair";
import { DUNE_DRAKE } from "@/lib/sim/scripts/cards/dune-drake";
import { FIRST_MATE } from "@/lib/sim/scripts/cards/first-mate";
import { GAREN_MIGHT_OF_DEMACIA } from "@/lib/sim/scripts/cards/garen-might-of-demacia";
import { MADDENED_MARAUDER } from "@/lib/sim/scripts/cards/maddened-marauder";
import { MYSTIC_PORO } from "@/lib/sim/scripts/cards/mystic-poro";
import { TIBBERS } from "@/lib/sim/scripts/cards/tibbers";
import { TRAVELING_MERCHANT } from "@/lib/sim/scripts/cards/traveling-merchant";
import { scenario } from "./harness";

/**
 * Starter lot #102: the triggered abilities ("When you play me", "When I move", "When I attack",
 * "At the end of your turn", "When you conquer", [Vision]). The printed text is the catalog's;
 * the scenarios use the real intents. A card played here costs nothing (`free`): the cost is not
 * what these scenarios test, and playing it from the hand still goes through `playCard`.
 */
const LOT = [
  ANNIE_DARK_CHILD,
  ANNIE_STUBBORN,
  MYSTIC_PORO,
  TRAVELING_MERCHANT,
  MADDENED_MARAUDER,
  TIBBERS,
  GAREN_MIGHT_OF_DEMACIA,
  CRACKSHOT_CORSAIR,
  FIRST_MATE,
  DUNE_DRAKE,
];
const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT];

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const darkChild = def("Annie - Dark Child");
const stubborn = free("Annie - Stubborn");
const poro = free("Mystic Poro");
const merchant = free("Traveling Merchant");
const marauder = free("Maddened Marauder");
const tibbers = free("Tibbers");
const garen = def("Garen - Might of Demacia");
const corsair = free("Crackshot Corsair");
const mate = free("First Mate");
const drake = free("Dune Drake");
// Filler: an unscripted unit (Might 4), two spells and a rune.
const sergeant = free("Vanguard Sergeant");
const incinerate = free("Incinerate");
const gust = free("Gust");
const rune = def("Fury Rune");
const defs = Object.fromEntries(
  [
    darkChild,
    stubborn,
    poro,
    merchant,
    marauder,
    tibbers,
    garen,
    corsair,
    mate,
    drake,
    sergeant,
    incinerate,
    gust,
    rune,
  ].map((card) => [card.id, card]),
);

const providers = DEFAULT_RULES.effectProviders;
type Game = ReturnType<typeof scenario>;

const defOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.defId;
const idsOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash" | "mainDeck") =>
  game.state.players[seat][zone];
const named = (game: Game, seat: Seat, zone: "hand" | "base" | "trash", defId: string) =>
  idsOf(game, seat, zone).filter((id) => defOf(game, id) === defId);
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const bf = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

/** The options of the pending `chooseObjects` decision. */
const optionsOf = (game: Game): readonly CardInstanceId[] =>
  game.state.pendingDecision!.options as readonly CardInstanceId[];

/** Passes Priority until the Chain is empty: every trigger put on it resolves. */
function resolveAll(game: Game) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

/** Passes Priority until the Chain is empty or a player has to answer a decision. */
function settle(game: Game) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

/** Moves `ids` (already in p1's or p2's hand or base) to battlefield `index`, held by `seat`. */
function placeAt(game: Game, index: 0 | 1, seat: Seat, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
    draft.battlefields[index]!.controller = seat;
  });
}

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual(LOT.map(({ name }) => name).sort());
    for (const { name } of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("make toCardDefinition carry the triggered abilities and keywords", () => {
    for (const name of LOT.map((script) => script.name)) {
      const definition = toCardDefinition(findCatalogCard(name)!);
      const triggered = (definition.abilities ?? []).filter((a) => a.kind === "triggered");
      const vision = (definition.keywords ?? []).some((keyword) => keyword.id === "vision");
      expect(triggered.length > 0 || vision, name).toBe(true);
    }
  });
});

describe("Annie - Stubborn: When you play me, return a spell from your trash to your hand.", () => {
  function setup(trash: readonly string[], opponentTrash: readonly string[] = []) {
    const game = scenario(
      { p1: { hand: [stubborn.id, ...trash] }, p2: { hand: [...opponentTrash] } },
      defs,
      scripts,
    );
    game.edit((draft) => {
      const toTrash = (seat: Seat) => {
        draft.players[seat].trash.push(...draft.players[seat].hand.filter((id) => !isStubborn(id)));
        draft.players[seat].hand = draft.players[seat].hand.filter(isStubborn);
      };
      const isStubborn = (id: CardInstanceId) => draft.cards[id]!.defId === stubborn.id;
      toTrash("p1");
      toTrash("p2");
    });
    return game;
  }

  it("asks which spell to return when the trash has 2+ spells, and returns only that one", () => {
    const game = setup([incinerate.id, gust.id, sergeant.id], [gust.id]);
    game.play(stubborn.id);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    const [first, second] = named(game, "p1", "trash", incinerate.id).concat(
      named(game, "p1", "trash", gust.id),
    );
    // Only p1's two spells: not the unit in p1's trash, not p2's spell.
    expect([...optionsOf(game)].sort()).toEqual([first, second].sort());
    game.decide([second]);
    resolveAll(game);
    // A card that changes zones is a new object (124): the returned spell has a new id.
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", gust.id)).toHaveLength(0);
    expect(named(game, "p1", "trash", incinerate.id)).toEqual([first]);
    expect(named(game, "p2", "trash", gust.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", sergeant.id)).toHaveLength(1);
  });

  it("takes the only spell without asking", () => {
    const game = setup([incinerate.id, sergeant.id]);
    game.play(stubborn.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(named(game, "p1", "hand", incinerate.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", incinerate.id)).toHaveLength(0);
  });

  it("does nothing with no spell in the trash, and does not stop the game", () => {
    const game = setup([sergeant.id]);
    game.play(stubborn.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(idsOf(game, "p1", "hand")).toEqual([]);
    expect(idsOf(game, "p1", "trash").map((id) => defOf(game, id))).toEqual([sergeant.id]);
    expect(named(game, "p1", "base", stubborn.id)).toHaveLength(1);
  });

  it("does not trigger when another card is played, only on its own play", () => {
    const game = scenario({ p1: { hand: [sergeant.id], base: [stubborn.id] } }, defs, scripts);
    game.play(sergeant.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = setup([incinerate.id, gust.id]);
      game.play(stubborn.id);
      game.decide([optionsOf(game)[0]]);
      resolveAll(game);
      return game;
    };
    expect(hashState(run().state)).toBe(hashState(run().state));
  });
});

describe("Tibbers: When you play me, deal 3 to all units at battlefields.", () => {
  function board() {
    const game = scenario(
      {
        p1: { hand: [tibbers.id], base: [sergeant.id, sergeant.id, poro.id] },
        p2: { base: [sergeant.id, sergeant.id, poro.id] },
      },
      defs,
      scripts,
    );
    const [mine, myBase, myWeak] = idsOf(game, "p1", "base");
    const [theirs, theirBase, theirWeak] = idsOf(game, "p2", "base");
    placeAt(game, 0, "p2", [theirs!, theirWeak!]);
    placeAt(game, 1, "p1", [mine!, myWeak!]);
    return {
      game,
      mine: mine!,
      myBase: myBase!,
      myWeak: myWeak!,
      theirs: theirs!,
      theirBase: theirBase!,
      theirWeak: theirWeak!,
    };
  }

  it("hits the units of both players at battlefields and none in a base", () => {
    const { game, mine, myBase, theirs, theirBase } = board();
    game.play(tibbers.id);
    // No choice: it is "all units", not a target.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[mine]!.damage).toBe(3);
    expect(game.state.cards[theirs]!.damage).toBe(3);
    expect(game.state.cards[myBase]!.damage).toBe(0);
    expect(game.state.cards[theirBase]!.damage).toBe(0);
    // Tibbers itself enters the Base: untouched.
    const [self] = named(game, "p1", "base", tibbers.id);
    expect(game.state.cards[self!]!.damage).toBe(0);
  });

  it("kills the units whose Might is 3 or less (Mystic Poro, Might 2) and sends them to the trash", () => {
    const { game, myWeak, theirWeak } = board();
    game.play(tibbers.id);
    resolveAll(game);
    expect(named(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(named(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(bf(game, 0).units).not.toContain(theirWeak);
    expect(bf(game, 1).units).not.toContain(myWeak);
  });

  it("does nothing, and does not fail, with no units at battlefields", () => {
    const game = scenario({ p1: { hand: [tibbers.id], base: [sergeant.id] } }, defs, scripts);
    game.play(tibbers.id);
    resolveAll(game);
    for (const id of idsOf(game, "p1", "base")) expect(game.state.cards[id]!.damage).toBe(0);
  });
});

describe("Annie - Dark Child: At the end of your turn, ready 2 runes.", () => {
  function endOfTurn(exhausted: number, ready = 0) {
    const game = scenario(
      {
        p1: {
          legend: darkChild.id,
          exhaustedRunes: Array<string>(exhausted).fill(rune.id),
          runes: Array<string>(ready).fill(rune.id),
          mainDeck: Array<string>(5).fill(gust.id),
        },
        p2: {
          exhaustedRunes: Array<string>(3).fill(rune.id),
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
      scripts,
    );
    game.apply({ type: "endTurn", seat: "p1" });
    return game;
  }
  const exhaustedRunes = (game: Game, seat: Seat) =>
    idsOf(game, seat, "base").filter(
      (id) => defOf(game, id) === rune.id && game.state.cards[id]!.exhausted,
    );

  it("readies 2 of the exhausted runes at the end of the owner's turn", () => {
    const game = endOfTurn(4);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 2 },
    });
    expect(optionsOf(game)).toHaveLength(4);
    const picked = optionsOf(game).slice(1, 3);
    game.decide(picked);
    resolveAll(game);
    expect(exhaustedRunes(game, "p1")).toHaveLength(2);
    for (const id of picked) expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("readies only the runes that are exhausted: one exhausted rune, one readied", () => {
    const game = endOfTurn(1, 3);
    const [only] = exhaustedRunes(game, "p1");
    game.decide([only]);
    resolveAll(game);
    expect(exhaustedRunes(game, "p1")).toHaveLength(0);
  });

  it("does nothing when no rune is exhausted", () => {
    const game = endOfTurn(0, 4);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(exhaustedRunes(game, "p1")).toHaveLength(0);
  });

  it("does not ready runes at the end of the opponent's turn", () => {
    const game = endOfTurn(4);
    game.decide(optionsOf(game).slice(0, 2));
    resolveAll(game);
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(exhaustedRunes(game, "p1")).toHaveLength(2);
    const { events } = game.apply({ type: "endTurn", seat: "p2" });
    // p2's Ending Step passes with nothing on the Chain: p1's legend stayed quiet. (The
    // `readied` events after the next turn starts are p1's own Beginning Phase.)
    const untilNextTurn = events.slice(
      0,
      events.findIndex((event) => event.kind === "turnStarted"),
    );
    expect(untilNextTurn.some((event) => event.kind === "readied")).toBe(false);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.turn).toMatchObject({ number: 3, turnPlayer: "p1" });
  });

  it("readies the owner's runes, not the opponent's", () => {
    const game = endOfTurn(2);
    expect(optionsOf(game).every((id) => game.state.cards[id]!.controller === "p1")).toBe(true);
  });
});

describe("Mystic Poro: [Vision]", () => {
  function play() {
    const game = scenario(
      { p1: { hand: [poro.id], mainDeck: [sergeant.id, incinerate.id, gust.id] } },
      defs,
      scripts,
    );
    const top = idsOf(game, "p1", "mainDeck")[0]!;
    game.play(poro.id);
    settle(game);
    return { game, top };
  }
  /** Answers the Predict: the cards to recycle (437), then whatever else it asks. */
  function answer(game: Game, recycle: readonly CardInstanceId[]) {
    game.decide(recycle);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  }

  it("has the keyword", () => {
    const game = scenario({ p1: { base: [poro.id] } }, defs, scripts);
    expect(keywordsOf(game.state, game.defs, idsOf(game, "p1", "base")[0]!, providers)).toEqual([
      { id: "vision" },
    ]);
  });

  it("looks at the top card of the Main Deck when played and may recycle it", () => {
    const { game, top } = play();
    expect(game.state.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseObjects",
      options: [top],
    });
    answer(game, [top]);
    const deck = idsOf(game, "p1", "mainDeck");
    expect(deck).toHaveLength(3);
    // Recycled to the bottom: a zone change, so a new object (124) of the same card.
    expect(defOf(game, deck.at(-1)!)).toBe(sergeant.id);
    expect(deck[0]).not.toBe(top);
  });

  it("keeps the card on top when the player declines", () => {
    const { game, top } = play();
    answer(game, []);
    expect(idsOf(game, "p1", "mainDeck")[0]).toBe(top);
  });

  it("asks only the player who looks: the opponent's view does not show the card", () => {
    const { game, top } = play();
    expect(game.state.pendingDecision!.seat).toBe("p1");
    const view = projectState(game.state, "p2");
    // The decision shows p2 that p1 picks among cards, but not which ones.
    expect(view.pendingDecision).toMatchObject({ options: [null] });
    expect(Object.hasOwn(view.cards, top)).toBe(false);
  });

  it("does not trigger when another card is played", () => {
    const game = scenario(
      { p1: { hand: [sergeant.id], base: [poro.id], mainDeck: [gust.id, gust.id] } },
      defs,
      scripts,
    );
    game.play(sergeant.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });
});

describe("Traveling Merchant: When I move, discard 1, then draw 1.", () => {
  function setup(hand: readonly string[]) {
    const game = scenario(
      { p1: { base: [merchant.id, sergeant.id], hand, mainDeck: [gust.id, gust.id, gust.id] } },
      defs,
      scripts,
    );
    const [mover, other] = idsOf(game, "p1", "base");
    const move = (unit: CardInstanceId) =>
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [unit],
        destination: { kind: "battlefield", id: bf(game, 0).card },
      });
    return { game, mover: mover!, other: other!, move };
  }

  it("discards a card of the player's choice, then draws one", () => {
    const { game, mover, move } = setup([incinerate.id, sergeant.id]);
    move(mover);
    settle(game);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const hand = idsOf(game, "p1", "hand");
    expect(optionsOf(game)).toEqual(expect.arrayContaining([...hand]));
    game.decide([hand[1]]);
    resolveAll(game);
    expect(idsOf(game, "p1", "trash").map((id) => defOf(game, id))).toEqual([sergeant.id]);
    const after = idsOf(game, "p1", "hand");
    expect(after).toHaveLength(2);
    expect(after).toContain(hand[0]);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("keeps the hand hidden: the opponent sees that p1 picks a card, not which ones", () => {
    const { game, mover, move } = setup([incinerate.id, sergeant.id]);
    move(mover);
    settle(game);
    const view = projectState(game.state, "p2");
    expect(view.pendingDecision).toMatchObject({ seat: "p1", options: [null, null] });
    for (const id of idsOf(game, "p1", "hand")) expect(Object.hasOwn(view.cards, id)).toBe(false);
  });

  it("replays to the same state", () => {
    const run = () => {
      const { game, mover, move } = setup([incinerate.id, sergeant.id]);
      move(mover);
      settle(game);
      game.decide([optionsOf(game)[0]]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("still draws when the hand is empty: nothing to discard", () => {
    const { game, mover, move } = setup([]);
    move(mover);
    resolveAll(game);
    expect(idsOf(game, "p1", "trash")).toEqual([]);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not trigger when another unit moves", () => {
    const { game, other, move } = setup([incinerate.id]);
    move(other);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(idsOf(game, "p1", "hand")).toHaveLength(1);
  });

  it("does not trigger when it is played", () => {
    const game = scenario({ p1: { hand: [merchant.id, incinerate.id] } }, defs, scripts);
    game.play(merchant.id);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });
});

describe("Maddened Marauder: [Tank]. When you play me, move a unit from a battlefield to its base.", () => {
  function setup(units: "none" | "one" | "two") {
    const game = scenario(
      {
        p1: { hand: [marauder.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
      scripts,
    );
    const [mine, myBase] = idsOf(game, "p1", "base");
    const [theirs, theirBase] = idsOf(game, "p2", "base");
    if (units !== "none") placeAt(game, 0, "p2", [theirs!]);
    if (units === "two") placeAt(game, 1, "p1", [mine!]);
    return { game, mine: mine!, myBase: myBase!, theirs: theirs!, theirBase: theirBase! };
  }

  it("has [Tank]", () => {
    const game = scenario({ p1: { base: [marauder.id] } }, defs, scripts);
    const [unit] = idsOf(game, "p1", "base");
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "tank" }]);
  });

  it("asks which unit when there are 2+ at battlefields, and sends the chosen one to its owner's base", () => {
    const { game, mine, myBase, theirs, theirBase } = setup("two");
    game.play(marauder.id);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    // The options are the units at battlefields, of both players: never a unit in a base.
    expect([...optionsOf(game)].sort()).toEqual([mine, theirs].sort());
    expect(optionsOf(game)).not.toContain(myBase);
    expect(optionsOf(game)).not.toContain(theirBase);
    game.decide([theirs]);
    resolveAll(game);
    expect(bf(game, 0).units).toEqual([]);
    expect(idsOf(game, "p2", "base")).toContain(theirs);
    expect(bf(game, 1).units).toEqual([mine]);
  });

  it("takes the only unit at a battlefield without asking", () => {
    const { game, theirs } = setup("one");
    game.play(marauder.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(bf(game, 0).units).toEqual([]);
    expect(idsOf(game, "p2", "base")).toContain(theirs);
  });

  it("does nothing when no unit is at a battlefield", () => {
    const { game, myBase, theirBase } = setup("none");
    game.play(marauder.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(idsOf(game, "p1", "base")).toContain(myBase);
    expect(idsOf(game, "p2", "base")).toContain(theirBase);
    expect(named(game, "p1", "base", marauder.id)).toHaveLength(1);
  });
});

describe("Garen - Might of Demacia: When you conquer, if you have 4+ units at that battlefield, draw 2.", () => {
  /** p1's `count` ready units move to the open first battlefield; `elsewhere` already hold the second. */
  function conquer(count: number, { elsewhere = 0, legendOf = "p1" as Seat } = {}) {
    const game = scenario(
      {
        p1: {
          legend: legendOf === "p1" ? garen.id : "",
          base: Array<string>(count + elsewhere).fill(sergeant.id),
          mainDeck: Array<string>(5).fill(gust.id),
        },
        p2: {
          legend: legendOf === "p2" ? garen.id : "",
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
      scripts,
    );
    const units = idsOf(game, "p1", "base");
    if (elsewhere > 0) placeAt(game, 1, "p1", units.slice(count));
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: units.slice(0, count),
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    // Moving to an open battlefield opens a Showdown; with no Combat, passing Focus conquers it.
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    return game;
  }
  const handSize = (game: Game, seat: Seat) => idsOf(game, seat, "hand").length;

  it("draws 2 with 4 units at the conquered battlefield", () => {
    const game = conquer(4);
    expect(bf(game, 0).controller).toBe("p1");
    expect(game.state.players.p1.points).toBe(1);
    expect(handSize(game, "p1")).toBe(2);
  });

  it("draws 2 with more than 4 units", () => {
    expect(handSize(conquer(5), "p1")).toBe(2);
  });

  it("does not draw with 3 units", () => {
    const game = conquer(3);
    expect(bf(game, 0).controller).toBe("p1");
    expect(handSize(game, "p1")).toBe(0);
  });

  it("counts only the units at the conquered battlefield, not the ones elsewhere", () => {
    const game = conquer(3, { elsewhere: 3 });
    expect(bf(game, 0).controller).toBe("p1");
    expect(handSize(game, "p1")).toBe(0);
  });

  it("does not draw when the opponent's legend is Garen", () => {
    const game = conquer(4, { legendOf: "p2" });
    expect(bf(game, 0).controller).toBe("p1");
    expect(handSize(game, "p1")).toBe(0);
    expect(handSize(game, "p2")).toBe(0);
  });
});

/**
 * p1's `attackers` (ready, in the Base) move to the first battlefield, held by p2 with its
 * `defenders`: a Combat Showdown opens and `combatStarted` fires.
 */
function combatOf(attackerIds: string[], defenderIds: string[]) {
  const game = scenario({ p1: { base: attackerIds }, p2: { base: defenderIds } }, defs, scripts);
  const attackers = [...idsOf(game, "p1", "base")];
  const defenders = [...idsOf(game, "p2", "base")];
  placeAt(game, 0, "p2", defenders);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: attackers,
    destination: { kind: "battlefield", id: bf(game, 0).card },
  });
  return { game, attackers, defenders };
}

describe("Crackshot Corsair: When I attack, deal 1 to an enemy unit here.", () => {
  it("asks which enemy unit here when there are 2+, and deals 1 to it", () => {
    const { game, defenders } = combatOf([corsair.id], [sergeant.id, sergeant.id]);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect([...optionsOf(game)].sort()).toEqual([...defenders].sort());
    game.decide([defenders[1]]);
    resolveAll(game);
    expect(game.state.cards[defenders[1]!]!.damage).toBe(1);
    expect(game.state.cards[defenders[0]!]!.damage).toBe(0);
  });

  it("takes the only enemy unit without asking", () => {
    const { game, defenders } = combatOf([corsair.id], [sergeant.id]);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[defenders[0]!]!.damage).toBe(1);
  });

  it("does not hit friendly units or enemy units in a base", () => {
    const game = scenario(
      { p1: { base: [corsair.id, sergeant.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [attacker, ally] = idsOf(game, "p1", "base");
    const [here, away] = idsOf(game, "p2", "base");
    placeAt(game, 0, "p2", [here!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!, ally!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[here!]!.damage).toBe(1);
    expect(game.state.cards[ally!]!.damage).toBe(0);
    expect(game.state.cards[away!]!.damage).toBe(0);
  });

  it("does not trigger when it moves to an empty battlefield (no Combat)", () => {
    const game = scenario({ p1: { base: [corsair.id] } }, defs, scripts);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [...idsOf(game, "p1", "base")],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does not trigger when it defends", () => {
    const { game, attackers } = combatOf([sergeant.id], [corsair.id]);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[attackers[0]!]!.damage).toBe(0);
  });
});

describe("First Mate: When you play me, ready another unit.", () => {
  function setup() {
    const game = scenario(
      { p1: { hand: [mate.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    game.edit((draft) => {
      for (const id of [...draft.players.p1.base, ...draft.players.p2.base]) {
        draft.cards[id]!.exhausted = true;
      }
    });
    return { game, mine: idsOf(game, "p1", "base")[0]!, theirs: idsOf(game, "p2", "base")[0]! };
  }

  it("asks for another unit (never itself) and readies the chosen one", () => {
    const { game, mine, theirs } = setup();
    game.play(mate.id);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect([...optionsOf(game)].sort()).toEqual([mine, theirs].sort());
    game.decide([mine]);
    resolveAll(game);
    expect(game.state.cards[mine]!.exhausted).toBe(false);
    expect(game.state.cards[theirs]!.exhausted).toBe(true);
  });

  it("does nothing when it is the only unit", () => {
    const game = scenario({ p1: { hand: [mate.id] } }, defs, scripts);
    game.play(mate.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const [self] = named(game, "p1", "base", mate.id);
    // A unit that enters exhausted stays exhausted: it did not ready itself.
    expect(game.state.cards[self!]!.exhausted).toBe(true);
  });

  it("does not trigger when another unit is played", () => {
    const game = scenario({ p1: { hand: [sergeant.id], base: [mate.id] } }, defs, scripts);
    game.play(sergeant.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });
});

describe("Dune Drake: When I attack, give me +2 Might this turn if there is a ready enemy unit here.", () => {
  /** Like `combatOf`, with the defenders exhausted first when asked. */
  function attack(attackerIds: string[], defenderIds: string[], defendersExhausted = false) {
    const game = scenario({ p1: { base: attackerIds }, p2: { base: defenderIds } }, defs, scripts);
    const attackers = [...idsOf(game, "p1", "base")];
    const defenders = [...idsOf(game, "p2", "base")];
    placeAt(game, 0, "p2", defenders);
    game.edit((draft) => {
      for (const id of defenders) draft.cards[id]!.exhausted = defendersExhausted;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: attackers,
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    resolveAll(game);
    return { game, attackers, defenders };
  }

  it("gets +2 Might when a ready enemy unit is here", () => {
    const { game, attackers } = attack([drake.id], [sergeant.id]);
    expect(mightOf(game, attackers[0]!)).toBe(7);
  });

  it("gets +2 Might when only one of the enemy units here is ready", () => {
    const { game, attackers } = attack([drake.id], [sergeant.id, sergeant.id]);
    game.edit((draft) => {
      draft.cards[draft.battlefields[0]!.units[0]!]!.exhausted = true;
    });
    expect(mightOf(game, attackers[0]!)).toBe(7);
  });

  it("gets nothing when every enemy unit here is exhausted", () => {
    const { game, attackers } = attack([drake.id], [sergeant.id], true);
    expect(mightOf(game, attackers[0]!)).toBe(5);
  });

  it("does not count a ready enemy unit in a base: only one here", () => {
    const game = scenario(
      { p1: { base: [drake.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [attacker] = idsOf(game, "p1", "base");
    const [here, away] = idsOf(game, "p2", "base");
    placeAt(game, 0, "p2", [here!]);
    game.edit((draft) => {
      draft.cards[here!]!.exhausted = true;
      draft.cards[away!]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    resolveAll(game);
    expect(mightOf(game, attacker!)).toBe(5);
  });

  it("gets nothing when it defends", () => {
    const { game, defenders } = attack([sergeant.id], [drake.id]);
    expect(mightOf(game, defenders[0]!)).toBe(5);
  });

  it("lasts for the turn: the bonus is a This Turn effect", () => {
    const { game } = attack([drake.id], [sergeant.id]);
    expect(game.state.effects).toEqual([expect.objectContaining({ duration: "thisTurn" })]);
  });
});
