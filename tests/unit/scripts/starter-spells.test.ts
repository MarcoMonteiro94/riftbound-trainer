import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  IllegalIntentError,
  getMight,
  hashState,
  applyIntent,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap, cardScriptSchema, validateScript } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { BACK_TO_BACK } from "@/lib/sim/scripts/cards/back-to-back";
import { DECISIVE_STRIKE } from "@/lib/sim/scripts/cards/decisive-strike";
import { DISINTEGRATE } from "@/lib/sim/scripts/cards/disintegrate";
import { FIRESTORM } from "@/lib/sim/scripts/cards/firestorm";
import { FLASH } from "@/lib/sim/scripts/cards/flash";
import { GUST } from "@/lib/sim/scripts/cards/gust";
import { INCINERATE } from "@/lib/sim/scripts/cards/incinerate";
import { MORBID_RETURN } from "@/lib/sim/scripts/cards/morbid-return";
import { scenario } from "./harness";

/**
 * Starter lot #101: the Annie and Garen spells that only deal damage, kill, move, return or
 * give Might this turn. The printed text and timing keyword ([Action]/[Reaction]) are the
 * catalog's; the scripts are the real ones; the scenarios use the real intents. Costs are
 * zeroed: this lot checks resolution, targets, durations and timing, not payment.
 */
const LOT = [
  INCINERATE,
  DISINTEGRATE,
  FIRESTORM,
  GUST,
  FLASH,
  MORBID_RETURN,
  BACK_TO_BACK,
  DECISIVE_STRIKE,
];
const NAMES = LOT.map(({ name }) => name);

const free = (name: string): CardDefinition => ({
  ...toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {}),
  energyCost: 0,
  powerCost: [],
});
const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});
const spellDefs = Object.fromEntries(NAMES.map((name) => [free(name).id, free(name)]));
const id = (name: string) => free(name).id;
const defs = {
  ...spellDefs,
  one: unit("one", 1),
  two: unit("two", 2),
  three: unit("three", 3),
  four: unit("four", 4),
  filler: unit("filler", 1),
};

type Game = ReturnType<typeof makeGame>;

function makeGame(setup: Parameters<typeof scenario>[0]) {
  return scenario(setup, defs, LOT);
}

const baseOf = (game: Game, seat: Seat) => game.state.players[seat].base;
const toBattlefield = (game: Game, unitId: CardInstanceId, index = 0) =>
  game.edit((draft) => {
    moveCard(draft, unitId, { zone: "battlefield", battlefield: index, slot: "units" });
  });
const toTrash = (game: Game, cardId: CardInstanceId, seat: Seat) =>
  game.edit((draft) => {
    moveCard(draft, cardId, { zone: "trash", seat });
  });
const names = (game: Game, ids: readonly CardInstanceId[]) =>
  ids.map((cardId) => game.state.cards[cardId]!.defId);
const handOf = (game: Game, seat: Seat) => names(game, game.state.players[seat].hand);
const damageOf = (game: Game, cardId: CardInstanceId) => game.state.cards[cardId]!.damage;
const mightOf = (game: Game, cardId: CardInstanceId) =>
  getMight(game.state, game.defs, cardId, DEFAULT_RULES.effectProviders);

/** The ids the pending `chooseObjects` decision offers. */
function offered(game: Game): string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return [...(decision.options as unknown as { id: string }[]).map((option) => option.id ?? option)]
    .map(String)
    .sort();
}

/** Plays `name`, answers each decision in order and lets it resolve. */
function cast(game: Game, name: string, answers: unknown[] = []) {
  game.play(id(name));
  for (const answer of answers) if (game.state.pendingDecision) game.decide(answer);
  // A spell can put further items on the Chain (Disintegrate's draw Reflexive Trigger, #1390).
  for (let guard = 0; guard < 10 && game.state.chain.items.length > 0; guard++) game.passBoth();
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

/** p1's `attackers` (in the Base) move to the first battlefield, held by p2: a Showdown opens. */
function showdown(game: Game) {
  const attackers = [...baseOf(game, "p1")];
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: attackers,
    destination: { kind: "battlefield", id: field },
  });
  expect(game.state.showdown).not.toBeNull();
}

/** Turns it into p2's turn with p1 holding Priority, so only the timing is in question. */
function opponentsTurn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p1";
  });
}

describe("starter spells lot #101", () => {
  it("every script passes buildScriptMap and is in the registry", () => {
    expect(() => buildScriptMap(LOT)).not.toThrow();
    for (const name of NAMES) expect(Object.hasOwn(CARD_SCRIPTS, name)).toBe(true);
  });

  it("Firestorm reads the battlefield it chose: an `at` filter on a name never bound is rejected", () => {
    const steps = (FIRESTORM.effect as unknown as { steps: unknown[] }).steps;
    const broken = { ...FIRESTORM, effect: { kind: "sequence", steps: steps.slice(1) } };
    expect(validateScript(cardScriptSchema.parse(broken))).toEqual([
      { path: "effect.steps.0.target.at", message: '"field" is used before it is bound' },
    ]);
    expect(validateScript(cardScriptSchema.parse(FIRESTORM))).toEqual([]);
  });

  it("a script keeps the printed timing keyword of its card, Firestorm has none", () => {
    const timing = (name: string) => free(name).keywords?.map(({ id: keyword }) => keyword);
    expect(timing("Incinerate")).toEqual(["action"]);
    expect(timing("Disintegrate")).toEqual(["action"]);
    expect(timing("Morbid Return")).toEqual(["action"]);
    expect(timing("Decisive Strike")).toEqual(["action"]);
    expect(timing("Gust")).toEqual(["reaction"]);
    expect(timing("Flash")).toEqual(["reaction"]);
    expect(timing("Back to Back")).toEqual(["reaction"]);
    expect(timing("Firestorm") ?? []).toEqual([]);
  });
});

describe("Incinerate: [Action]. Deal 2 to a unit at a battlefield.", () => {
  const incinerate = id("Incinerate");

  it("rejects the play when the only enemy unit is in a base", () => {
    const game = makeGame({ p1: { hand: [incinerate] }, p2: { base: ["two"] } });
    expect(rejectionOf(() => game.play(incinerate)).code).toBe("no_legal_targets");
    expect(handOf(game, "p1")).toEqual([incinerate]);
  });

  it("offers only the units at a battlefield, friendly or enemy, never one in a base", () => {
    const game = makeGame({
      p1: { hand: [incinerate], base: ["three", "three"] },
      p2: { base: ["two", "two"] },
    });
    const [mineAtField, mineInBase] = baseOf(game, "p1");
    const [enemyAtField, enemyInBase] = baseOf(game, "p2");
    toBattlefield(game, mineAtField!);
    toBattlefield(game, enemyAtField!);
    game.play(incinerate);
    expect(offered(game)).toEqual([mineAtField!, enemyAtField!].sort());
    expect(offered(game)).not.toContain(mineInBase);
    expect(offered(game)).not.toContain(enemyInBase);
  });

  it("deals 2 to a unit at a battlefield that survives it", () => {
    const game = makeGame({ p1: { hand: [incinerate] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "Incinerate");
    expect(damageOf(game, target)).toBe(2);
    expect(game.state.battlefields[0]!.units).toEqual([target]);
  });

  it("lethal damage sends the unit to the trash in the Cleanup", () => {
    const game = makeGame({ p1: { hand: [incinerate] }, p2: { base: ["two"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "Incinerate");
    expect(game.state.cards[target]).toBeUndefined();
    expect(names(game, game.state.players.p2.trash)).toEqual(["two"]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
    expect(names(game, game.state.players.p1.trash)).toEqual([incinerate]);
  });

  it("is an [Action]: it can be played in a Showdown, but not in the opponent's turn", () => {
    const inShowdown = makeGame({
      p1: { hand: [incinerate], base: ["three"] },
      p2: { base: ["three"] },
    });
    const enemy = baseOf(inShowdown, "p2")[0]!;
    toBattlefield(inShowdown, enemy);
    showdown(inShowdown);
    cast(inShowdown, "Incinerate", [[enemy]]);
    expect(damageOf(inShowdown, enemy)).toBe(2);

    const theirTurn = makeGame({ p1: { hand: [incinerate] }, p2: { base: ["two"] } });
    toBattlefield(theirTurn, baseOf(theirTurn, "p2")[0]!);
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(incinerate)).code).toBe("invalid_timing");
  });
});

describe("Disintegrate: [Action]. Deal 3 to a unit at a battlefield. If this kills it, draw 1.", () => {
  const disintegrate = id("Disintegrate");

  it("rejects the play when the only unit is in a base", () => {
    const game = makeGame({ p1: { hand: [disintegrate] }, p2: { base: ["three"] } });
    expect(rejectionOf(() => game.play(disintegrate)).code).toBe("no_legal_targets");
  });

  it("a lethal hit draws 1 and the unit dies in the Cleanup", () => {
    const game = makeGame({
      p1: { hand: [disintegrate], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "Disintegrate");
    expect(handOf(game, "p1")).toEqual(["filler"]);
    expect(game.state.cards[target]).toBeUndefined();
    expect(names(game, game.state.players.p2.trash)).toEqual(["three"]);
  });

  it("a hit that does not kill it draws nothing and leaves the damage", () => {
    const game = makeGame({
      p1: { hand: [disintegrate], mainDeck: ["filler"] },
      p2: { base: ["four"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "Disintegrate");
    expect(handOf(game, "p1")).toEqual([]);
    expect(damageOf(game, target)).toBe(3);
  });

  it("can be played in a Showdown", () => {
    const game = makeGame({
      p1: { hand: [disintegrate], base: ["four"], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    const enemy = baseOf(game, "p2")[0]!;
    toBattlefield(game, enemy);
    showdown(game);
    // The attacker is a legal target too (a unit at a battlefield): the player picks the enemy.
    cast(game, "Disintegrate", [[enemy]]);
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });
});

describe("Firestorm: Deal 3 to all enemy units at a battlefield.", () => {
  const firestorm = id("Firestorm");

  /** p1 has a unit at the first battlefield; p2 has one at each and one in its base. */
  function board() {
    const game = makeGame({
      p1: { hand: [firestorm], base: ["four"] },
      p2: { base: ["four", "four", "four", "two"] },
    });
    const [mine] = baseOf(game, "p1");
    const [enemyA, enemyA2, enemyB, enemyInBase] = baseOf(game, "p2");
    toBattlefield(game, mine!, 0);
    toBattlefield(game, enemyA!, 0);
    toBattlefield(game, enemyA2!, 0);
    toBattlefield(game, enemyB!, 1);
    return { game, mine: mine!, enemyA: enemyA!, enemyA2: enemyA2!, enemyB: enemyB!, enemyInBase };
  }

  it("hits only the enemy units at the chosen battlefield", () => {
    const { game, mine, enemyA, enemyA2, enemyB, enemyInBase } = board();
    const field = game.state.battlefields[0]!.card;
    cast(game, "Firestorm", [[field]]);
    expect(damageOf(game, enemyA)).toBe(3);
    expect(damageOf(game, enemyA2)).toBe(3);
    expect(damageOf(game, mine)).toBe(0);
    expect(damageOf(game, enemyB)).toBe(0);
    expect(damageOf(game, enemyInBase!)).toBe(0);
  });

  it("choosing the other battlefield hits the units there instead", () => {
    const { game, enemyA, enemyB } = board();
    const field = game.state.battlefields[1]!.card;
    cast(game, "Firestorm", [[field]]);
    expect(damageOf(game, enemyB)).toBe(3);
    expect(damageOf(game, enemyA)).toBe(0);
  });

  it("units with lethal damage die in the Cleanup, the others stay", () => {
    const game = makeGame({
      p1: { hand: [firestorm] },
      p2: { base: ["three", "four", "two"] },
    });
    const [dies, survives, base] = baseOf(game, "p2");
    toBattlefield(game, dies!);
    toBattlefield(game, survives!);
    cast(game, "Firestorm", [[game.state.battlefields[0]!.card]]);
    expect(game.state.cards[dies!]).toBeUndefined();
    expect(damageOf(game, survives!)).toBe(3);
    expect(game.state.cards[base!]).toBeDefined();
    expect(names(game, game.state.players.p2.trash)).toEqual(["three"]);
  });

  it("an empty battlefield is a legal choice and deals nothing", () => {
    const game = makeGame({ p1: { hand: [firestorm] }, p2: { base: ["four"] } });
    const enemy = baseOf(game, "p2")[0]!;
    toBattlefield(game, enemy, 1);
    cast(game, "Firestorm", [[game.state.battlefields[0]!.card]]);
    expect(damageOf(game, enemy)).toBe(0);
    expect(names(game, game.state.players.p1.trash)).toEqual([firestorm]);
  });

  it("has no [Action] or [Reaction]: not in a Showdown, not in the opponent's turn", () => {
    const inShowdown = makeGame({
      p1: { hand: [firestorm], base: ["four"] },
      p2: { base: ["four"] },
    });
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    showdown(inShowdown);
    expect(rejectionOf(() => inShowdown.play(firestorm)).code).toBe("invalid_timing");

    const theirTurn = makeGame({ p1: { hand: [firestorm] }, p2: { base: ["four"] } });
    toBattlefield(theirTurn, baseOf(theirTurn, "p2")[0]!);
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(firestorm)).code).toBe("invalid_timing");
  });
});

describe("Gust: [Reaction]. Return a unit at a battlefield with 3 Might or less to its owner's hand.", () => {
  const gust = id("Gust");

  it("returns an enemy unit to its owner's hand, not to the caster's", () => {
    const game = makeGame({ p1: { hand: [gust] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "Gust");
    expect(handOf(game, "p2")).toEqual(["three"]);
    expect(handOf(game, "p1")).toEqual([]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("returns a friendly unit to its owner's hand too", () => {
    const game = makeGame({ p1: { hand: [gust], base: ["two"] } });
    toBattlefield(game, baseOf(game, "p1")[0]!);
    cast(game, "Gust");
    expect(handOf(game, "p1")).toEqual(["two"]);
  });

  it("rejects a unit with more than 3 Might and a unit in a base", () => {
    const heavy = makeGame({ p1: { hand: [gust] }, p2: { base: ["four"] } });
    toBattlefield(heavy, baseOf(heavy, "p2")[0]!);
    expect(rejectionOf(() => heavy.play(gust)).code).toBe("no_legal_targets");

    const inBase = makeGame({ p1: { hand: [gust] }, p2: { base: ["one"] } });
    expect(rejectionOf(() => inBase.play(gust)).code).toBe("no_legal_targets");
  });

  it("with a 4 Might and a 3 Might unit at a battlefield, only the lighter one is legal", () => {
    const game = makeGame({ p1: { hand: [gust] }, p2: { base: ["four", "three"] } });
    const [big, small] = baseOf(game, "p2");
    toBattlefield(game, big!);
    toBattlefield(game, small!);
    cast(game, "Gust");
    expect(handOf(game, "p2")).toEqual(["three"]);
    expect(game.state.battlefields[0]!.units).toEqual([big]);
  });

  it("is a [Reaction]: it can be played in the opponent's turn and in a Showdown", () => {
    const theirTurn = makeGame({ p1: { hand: [gust] }, p2: { base: ["two"] } });
    toBattlefield(theirTurn, baseOf(theirTurn, "p2")[0]!);
    opponentsTurn(theirTurn);
    cast(theirTurn, "Gust");
    expect(handOf(theirTurn, "p2")).toEqual(["two"]);

    const inShowdown = makeGame({
      p1: { hand: [gust], base: ["four"] },
      p2: { base: ["two"] },
    });
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    showdown(inShowdown);
    cast(inShowdown, "Gust");
    expect(handOf(inShowdown, "p2")).toEqual(["two"]);
  });
});

describe("Flash: [Reaction]. Move up to 2 friendly units to base.", () => {
  const flash = id("Flash");

  it("moves the 2 chosen friendly units from a battlefield to their base", () => {
    const game = makeGame({ p1: { hand: [flash], base: ["two", "three", "four"] } });
    const [a, b, c] = baseOf(game, "p1");
    for (const unitId of [a!, b!, c!]) toBattlefield(game, unitId);
    cast(game, "Flash", [[a, b]]);
    expect(game.state.battlefields[0]!.units).toEqual([c]);
    expect(baseOf(game, "p1")).toEqual(expect.arrayContaining([a, b]));
    expect(baseOf(game, "p1")).not.toContain(c);
  });

  it("takes 1 unit, or none at all (up to 2)", () => {
    const one = makeGame({ p1: { hand: [flash], base: ["two", "three"] } });
    const [a, b] = baseOf(one, "p1");
    toBattlefield(one, a!);
    toBattlefield(one, b!);
    cast(one, "Flash", [[a]]);
    expect(one.state.battlefields[0]!.units).toEqual([b]);

    const none = makeGame({ p1: { hand: [flash], base: ["two", "three"] } });
    const [c, d] = baseOf(none, "p1");
    toBattlefield(none, c!);
    toBattlefield(none, d!);
    cast(none, "Flash", [[]]);
    expect(none.state.battlefields[0]!.units).toEqual([c, d]);
  });

  it("never offers an enemy unit", () => {
    const game = makeGame({ p1: { hand: [flash], base: ["two", "two"] }, p2: { base: ["two"] } });
    const [a, b] = baseOf(game, "p1");
    toBattlefield(game, a!);
    toBattlefield(game, b!);
    toBattlefield(game, baseOf(game, "p2")[0]!);
    game.play(flash);
    expect(offered(game)).toEqual([a!, b!].sort());
  });

  it("is a [Reaction]: it can be played in the opponent's turn and in a Showdown", () => {
    const theirTurn = makeGame({ p1: { hand: [flash], base: ["two", "three"] } });
    const [a, b] = baseOf(theirTurn, "p1");
    toBattlefield(theirTurn, a!);
    toBattlefield(theirTurn, b!);
    opponentsTurn(theirTurn);
    cast(theirTurn, "Flash", [[a, b]]);
    expect(theirTurn.state.battlefields[0]!.units).toEqual([]);

    const inShowdown = makeGame({
      p1: { hand: [flash], base: ["four"] },
      p2: { base: ["two"] },
    });
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    showdown(inShowdown);
    const attacker = inShowdown.state.battlefields[0]!.units.find(
      (unitId) => inShowdown.state.cards[unitId]!.owner === "p1",
    )!;
    cast(inShowdown, "Flash", [[attacker]]);
    expect(baseOf(inShowdown, "p1")).toContain(attacker);
    // The Showdown goes on without the unit that left: both players pass Focus and it closes.
    inShowdown.apply({ type: "passFocus", seat: inShowdown.state.showdown!.focus! });
    inShowdown.apply({ type: "passFocus", seat: inShowdown.state.showdown!.focus! });
    expect(inShowdown.state.showdown).toBeNull();
  });
});

describe("Morbid Return: [Action]. Return a unit from your trash to your hand.", () => {
  const morbid = id("Morbid Return");

  it("returns a unit of the caster's trash to the caster's hand", () => {
    const game = makeGame({ p1: { hand: [morbid], base: ["three"] } });
    const dead = baseOf(game, "p1")[0]!;
    toTrash(game, dead, "p1");
    cast(game, "Morbid Return");
    expect(handOf(game, "p1")).toEqual(["three"]);
    expect(game.state.players.p1.trash.map((cardId) => game.state.cards[cardId]!.defId)).toEqual([
      morbid,
    ]);
  });

  it("offers only units: not an enemy trash unit, not a spell in the trash", () => {
    const game = makeGame({
      p1: { hand: [morbid, id("Gust")], base: ["two", "three"] },
      p2: { base: ["four"] },
    });
    const [mineA, mineB] = baseOf(game, "p1");
    toTrash(game, mineA!, "p1");
    toTrash(game, mineB!, "p1");
    toTrash(game, baseOf(game, "p2")[0]!, "p2");
    const gustInHand = game.state.players.p1.hand.find((c) => names(game, [c])[0] === id("Gust"));
    toTrash(game, gustInHand!, "p1");
    // Moving a card makes a new object (124): read the ids from the trash now.
    const units = game.state.players.p1.trash.filter(
      (c) => game.state.cards[c]!.defId !== id("Gust"),
    );
    expect(units).toHaveLength(2);
    game.play(morbid);
    expect(offered(game)).toEqual([...units].sort());
  });

  it("rejects the play with no unit in your trash", () => {
    const game = makeGame({ p1: { hand: [morbid] }, p2: { base: ["four"] } });
    toTrash(game, baseOf(game, "p2")[0]!, "p2");
    expect(rejectionOf(() => game.play(morbid)).code).toBe("no_legal_targets");
  });

  it("is an [Action]: it can be played in a Showdown, but not in the opponent's turn", () => {
    const inShowdown = makeGame({
      p1: { hand: [morbid], base: ["four", "one"] },
      p2: { base: ["two"] },
    });
    const [attacker, dead] = baseOf(inShowdown, "p1");
    toTrash(inShowdown, dead!, "p1");
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    inShowdown.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    inShowdown.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: inShowdown.state.battlefields[0]!.card },
    });
    expect(inShowdown.state.showdown).not.toBeNull();
    cast(inShowdown, "Morbid Return");
    expect(handOf(inShowdown, "p1")).toEqual(["one"]);

    const theirTurn = makeGame({ p1: { hand: [morbid], base: ["one"] } });
    toTrash(theirTurn, baseOf(theirTurn, "p1")[0]!, "p1");
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(morbid)).code).toBe("invalid_timing");
  });
});

describe("Back to Back: [Reaction]. Give two friendly units each +2 Might this turn.", () => {
  const backToBack = id("Back to Back");

  it("gives each of the two chosen units +2 Might, and only them", () => {
    const game = makeGame({ p1: { hand: [backToBack], base: ["two", "three", "four"] } });
    const [a, b, c] = baseOf(game, "p1");
    cast(game, "Back to Back", [[a, b]]);
    expect([mightOf(game, a!), mightOf(game, b!), mightOf(game, c!)]).toEqual([4, 5, 4]);
  });

  it("is rejected with fewer than 2 friendly units, and never offers an enemy", () => {
    const alone = makeGame({ p1: { hand: [backToBack], base: ["two"] }, p2: { base: ["two"] } });
    expect(rejectionOf(() => alone.play(backToBack)).code).toBe("no_legal_targets");

    const game = makeGame({
      p1: { hand: [backToBack], base: ["two", "three", "four"] },
      p2: { base: ["two"] },
    });
    game.play(backToBack);
    expect(offered(game)).toEqual([...baseOf(game, "p1")].sort());
  });

  it("the Might goes back to the printed value when the turn ends", () => {
    const game = makeGame({ p1: { hand: [backToBack], base: ["two", "three"] } });
    const [a, b] = baseOf(game, "p1");
    cast(game, "Back to Back");
    expect([mightOf(game, a!), mightOf(game, b!)]).toEqual([4, 5]);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect([mightOf(game, a!), mightOf(game, b!)]).toEqual([2, 3]);
    expect(game.state.effects).toEqual([]);
  });

  it("is a [Reaction]: it can be played in the opponent's turn and in a Showdown", () => {
    const theirTurn = makeGame({ p1: { hand: [backToBack], base: ["two", "two"] } });
    const [a] = baseOf(theirTurn, "p1");
    opponentsTurn(theirTurn);
    cast(theirTurn, "Back to Back");
    expect(mightOf(theirTurn, a!)).toBe(4);

    const inShowdown = makeGame({
      p1: { hand: [backToBack], base: ["two", "two"] },
      p2: { base: ["two"] },
    });
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    const [x, y] = baseOf(inShowdown, "p1");
    showdown(inShowdown);
    cast(inShowdown, "Back to Back");
    expect([mightOf(inShowdown, x!), mightOf(inShowdown, y!)]).toEqual([4, 4]);
  });
});

describe("Decisive Strike: [Action]. Give friendly units +2 Might this turn.", () => {
  const strike = id("Decisive Strike");

  it("gives every friendly unit +2, at a battlefield and in the base, and no enemy", () => {
    const game = makeGame({
      p1: { hand: [strike], base: ["two", "three"] },
      p2: { base: ["two"] },
    });
    const [atField, inBase] = baseOf(game, "p1");
    const enemy = baseOf(game, "p2")[0]!;
    toBattlefield(game, atField!);
    cast(game, "Decisive Strike");
    expect(mightOf(game, atField!)).toBe(4);
    expect(mightOf(game, inBase!)).toBe(5);
    expect(mightOf(game, enemy)).toBe(2);
  });

  it("asks nothing and does not need a target: it resolves with no units at all", () => {
    const game = makeGame({ p1: { hand: [strike] } });
    game.play(strike);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(names(game, game.state.players.p1.trash)).toEqual([strike]);
  });

  it("the Might goes back to the printed value when the turn ends", () => {
    const game = makeGame({ p1: { hand: [strike], base: ["two", "three"] } });
    const [a, b] = baseOf(game, "p1");
    cast(game, "Decisive Strike");
    expect([mightOf(game, a!), mightOf(game, b!)]).toEqual([4, 5]);
    game.apply({ type: "endTurn", seat: "p1" });
    expect([mightOf(game, a!), mightOf(game, b!)]).toEqual([2, 3]);
    expect(game.state.effects).toEqual([]);
  });

  it("is an [Action]: it can be played in a Showdown, but not in the opponent's turn", () => {
    const inShowdown = makeGame({
      p1: { hand: [strike], base: ["two"] },
      p2: { base: ["two"] },
    });
    toBattlefield(inShowdown, baseOf(inShowdown, "p2")[0]!);
    const attacker = baseOf(inShowdown, "p1")[0]!;
    showdown(inShowdown);
    cast(inShowdown, "Decisive Strike");
    expect(mightOf(inShowdown, attacker)).toBe(4);

    const theirTurn = makeGame({ p1: { hand: [strike], base: ["two"] } });
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(strike)).code).toBe("invalid_timing");
  });
});

describe("replay", () => {
  it("Firestorm and Back to Back replay from the recorded intents to the same state", () => {
    const game = makeGame({
      p1: { hand: [id("Firestorm"), id("Back to Back")], base: ["one", "two"] },
      p2: { base: ["three", "four"] },
    });
    const [a, b] = baseOf(game, "p2");
    toBattlefield(game, a!);
    toBattlefield(game, b!);
    const staged = game.state;
    const intents = [
      game.play(id("Firestorm")).intent,
      game.decide([game.state.battlefields[0]!.card]).intent,
      game.apply({ type: "passPriority", seat: "p1" }).intent,
      game.apply({ type: "passPriority", seat: "p2" }).intent,
      game.play(id("Back to Back")).intent,
      game.apply({ type: "passPriority", seat: "p1" }).intent,
      game.apply({ type: "passPriority", seat: "p2" }).intent,
    ];
    let replayed = staged;
    for (const intent of intents) replayed = applyIntent(replayed, intent, game.defs).state;
    expect(hashState(replayed)).toBe(hashState(game.state));
    expect(game.state.cards[a!]).toBeUndefined();
  });
});
