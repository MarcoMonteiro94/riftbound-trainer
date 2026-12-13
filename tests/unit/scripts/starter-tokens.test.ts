import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  assertConservation,
  hashState,
  IllegalIntentError,
  legalIntents,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
  type PlayLocation,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CONFRONT } from "@/lib/sim/scripts/cards/confront";
import { FAITHFUL_MANUFACTOR } from "@/lib/sim/scripts/cards/faithful-manufactor";
import { NOXIAN_DRUMMER } from "@/lib/sim/scripts/cards/noxian-drummer";
import { POUTY_PORO } from "@/lib/sim/scripts/cards/pouty-poro";
import { RECRUIT_THE_VANGUARD } from "@/lib/sim/scripts/cards/recruit-the-vanguard";
import { SAI_SCOUT } from "@/lib/sim/scripts/cards/sai-scout";
import { SNEAKY_DECKHAND } from "@/lib/sim/scripts/cards/sneaky-deckhand";
import { scenario } from "./harness";

/**
 * Starter lot #104: tokens, a replacement and the remaining units. Recruit the Vanguard,
 * Faithful Manufactor and Noxian Drummer play Recruit tokens; Confront makes the units
 * played this turn enter ready; Pouty Poro has [Deflect]; Sneaky Deckhand and Sai Scout may
 * be played to an open battlefield. The cards are the catalog's; the scenarios use real intents.
 */
const LOT = [
  POUTY_PORO,
  SNEAKY_DECKHAND,
  SAI_SCOUT,
  FAITHFUL_MANUFACTOR,
  NOXIAN_DRUMMER,
  CONFRONT,
  RECRUIT_THE_VANGUARD,
];
const NAMES = LOT.map(({ name }) => name).sort();

const def = (name: string) => toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const poro = def("Pouty Poro");
const deckhand = def("Sneaky Deckhand");
const scout = def("Sai Scout");
const manufactor = def("Faithful Manufactor");
const drummer = def("Noxian Drummer");
const confront = def("Confront");
const vanguard = def("Recruit the Vanguard");
const rune = def("Order Rune");
// A unit with no text and no keyword.
const filler: CardDefinition = {
  id: "grunt",
  name: "Grunt",
  type: "unit",
  domains: [],
  energyCost: 1,
  powerCost: [],
  might: 2,
  tags: [],
};

// A spell with the effect "Choose a unit. Deal 1 to it." (the unit it targets decides Deflect).
const bolt: CardDefinition = {
  id: "bolt",
  name: "bolt",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const defs = {
  ...TOKEN_DEFINITIONS,
  ...Object.fromEntries(
    [poro, deckhand, scout, manufactor, drummer, confront, vanguard, rune].map((card) => [
      card.id,
      card,
    ]),
  ),
  bolt,
  grunt: filler,
};
const scripts = [
  ...BASIC_RUNE_SCRIPTS,
  ...LOT,
  {
    name: "bolt",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" },
        { kind: "deal", target: { bound: "t" }, amount: 1 },
      ],
    },
  },
];

type Game = ReturnType<typeof makeGame>;
const makeGame = (setup: Parameters<typeof scenario>[0]) => scenario(setup, defs, scripts);
const runes = (n: number) => Array<string>(n).fill(rune.id);

const cardsOf = (game: Game, defId: string) =>
  Object.values(game.state.cards).filter((card) => card.defId === defId);
const recruits = (game: Game) => cardsOf(game, "token:Recruit");
const idOf = (game: Game, defId: string, nth = 0) => cardsOf(game, defId)[nth]!.id;

/** Plays `defId` from the hand with the payment and the Location `legalIntents` offers. */
function playLegal(game: Game, seat: Seat, defId: string, location?: PlayLocation) {
  const cardId = game.state.players[seat].hand.find((id) => game.state.cards[id]!.defId === defId);
  const intent = legalIntents(game.state, seat, game.defs).find(
    (candidate) =>
      candidate.type === "playCard" &&
      candidate.cardId === cardId &&
      (location === undefined || JSON.stringify(candidate.location) === JSON.stringify(location)),
  );
  if (!intent) throw new Error(`${defId} has no legal play${location ? " there" : ""}`);
  return game.apply(intent);
}

const control = (game: Game, index: 0 | 1, seat: Seat | null) =>
  game.edit((draft) => {
    draft.battlefields[index]!.controller = seat;
  });
const field = (game: Game, index: 0 | 1) => game.state.battlefields[index]!.card;

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual(NAMES);
    for (const name of NAMES) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("have the Recruit token they play, written as a 1 Might unit", () => {
    expect(TOKEN_DEFINITIONS["token:Recruit"]).toMatchObject({
      name: "Recruit",
      type: "unit",
      might: 1,
    });
  });

  it("carry their printed text: one ability, a keyword or a spell effect each", () => {
    const shape = (name: string) => {
      const card = toCardDefinition(findCatalogCard(name)!);
      return {
        abilities: card.abilities?.length ?? 0,
        keywords: (card.keywords ?? []).map(({ id }) => id).sort(),
        effect: card.effect !== undefined,
      };
    };
    expect(shape("Pouty Poro")).toEqual({ abilities: 0, keywords: ["deflect"], effect: false });
    expect(shape("Sneaky Deckhand")).toEqual({ abilities: 1, keywords: [], effect: false });
    expect(shape("Sai Scout")).toEqual({ abilities: 1, keywords: ["vision"], effect: false });
    expect(shape("Faithful Manufactor").abilities).toBe(1);
    expect(shape("Noxian Drummer").abilities).toBe(1);
    expect(shape("Confront")).toEqual({ abilities: 0, keywords: ["action"], effect: true });
    expect(shape("Recruit the Vanguard")).toEqual({
      abilities: 0,
      keywords: ["action"],
      effect: true,
    });
  });
});

describe("the matrix of docs/starter-decks.md", () => {
  const doc = readFileSync(path.resolve(__dirname, "../../../docs/starter-decks.md"), "utf8");
  const rows = doc
    .split("\n")
    .filter((line) => line.startsWith("| ") && !/^\|[-\s|:]+$/.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => cells.length === 8);
  const inGroup = (group: string) =>
    rows.filter((cells) => cells[6] === group).map((cells) => cells[0]!);

  it("lists exactly this lot's cards (and the Recruit token) under #104", () => {
    expect(inGroup("#104").sort()).toEqual([...NAMES, "Recruit (token)"].sort());
  });

  it("leaves no card of the groups already scripted (#100, #103, #104) without a script, or without text", () => {
    for (const group of ["#100", "#103", "#104"]) {
      for (const name of inGroup(group)) {
        if (name === "Recruit (token)") {
          expect(Object.hasOwn(TOKEN_DEFINITIONS, "token:Recruit")).toBe(true);
          continue;
        }
        const row = rows.find((cells) => cells[0] === name)!;
        const noText = row[3]!.startsWith("(sem texto");
        expect(Object.hasOwn(CARD_SCRIPTS, name) || noText, name).toBe(true);
      }
    }
  });
});

describe("Recruit the Vanguard: play four 1 Might Recruit tokens to your base or a battlefield you control", () => {
  const cast = () => makeGame({ p1: { hand: [vanguard.id], runes: runes(6) } });

  it("plays four exhausted Recruits in the Base when no battlefield is controlled", () => {
    const game = cast();
    playLegal(game, "p1", vanguard.id);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    const found = recruits(game);
    expect(found).toHaveLength(4);
    for (const token of found) {
      expect(token).toMatchObject({ token: true, owner: "p1", controller: "p1", exhausted: true });
      expect(game.state.players.p1.base).toContain(token.id);
      expect(game.defs[token.defId]).toMatchObject({ might: 1 });
    }
    game.expectZone("p1", "trash", [vanguard.id]);
    assertConservation(game.state);
  });

  it("asks where each token goes, offering only the battlefields the player controls", () => {
    const game = cast();
    control(game, 0, "p1");
    control(game, 1, "p2");
    playLegal(game, "p1", vanguard.id);
    game.passBoth();
    const question = game.state.pendingDecision!;
    expect(question).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(question.options).toEqual([field(game, 0)]);
    expect(question.params).toMatchObject({ min: 0, max: 1 });
    // Declining every battlefield is the Base; both answers are legal intents.
    const answers = legalIntents(game.state, "p1", game.defs)
      .filter((intent) => intent.type === "decide")
      .map((intent) => intent.answer);
    expect(answers).toEqual(expect.arrayContaining([[], [field(game, 0)]]));
  });

  it("puts each token where the player says: some at the battlefield, some in the Base", () => {
    const game = cast();
    control(game, 0, "p1");
    playLegal(game, "p1", vanguard.id);
    game.passBoth();
    const at = [field(game, 0)];
    for (const answer of [at, [], at, at]) {
      expect(game.state.pendingDecision).not.toBeNull();
      game.decide(answer);
      assertConservation(game.state);
    }
    expect(game.state.pendingDecision).toBeNull();
    expect(recruits(game)).toHaveLength(4);
    expect(game.state.battlefields[0]!.units).toHaveLength(3);
    expect(game.state.players.p1.base.filter((id) => game.state.cards[id]!.token)).toHaveLength(1);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.battlefields[0]!.units).toHaveLength(3);
    for (const id of game.state.battlefields[0]!.units) {
      expect(game.state.cards[id]).toMatchObject({ token: true, controller: "p1" });
    }
    assertConservation(game.state);
  });

  it("can put all four at the same battlefield, and controlling two lets them split", () => {
    const game = cast();
    control(game, 0, "p1");
    control(game, 1, "p1");
    playLegal(game, "p1", vanguard.id);
    game.passBoth();
    expect(game.state.pendingDecision!.options).toEqual([field(game, 0), field(game, 1)]);
    for (const answer of [[field(game, 1)], [field(game, 1)], [field(game, 0)], []]) {
      game.decide(answer);
    }
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.battlefields[1]!.units).toHaveLength(2);
    expect(game.state.battlefields[0]!.units).toHaveLength(1);
    expect(game.state.players.p1.base.filter((id) => game.state.cards[id]!.token)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("rejects an answer that names a battlefield the player does not control", () => {
    const game = cast();
    control(game, 0, "p1");
    control(game, 1, "p2");
    playLegal(game, "p1", vanguard.id);
    game.passBoth();
    expect(() => game.decide([field(game, 1)])).toThrow(IllegalIntentError);
    expect(() => game.decide([field(game, 0), field(game, 0)])).toThrow(IllegalIntentError);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = cast();
      control(game, 0, "p1");
      const intents: IntentInput[] = [playLegal(game, "p1", vanguard.id).intent];
      intents.push(game.apply({ type: "passPriority", seat: "p1" }).intent);
      intents.push(game.apply({ type: "passPriority", seat: "p2" }).intent);
      for (const answer of [[field(game, 0)], [], [field(game, 0)], [field(game, 0)]]) {
        intents.push(game.decide(answer).intent);
      }
      return { game, intents };
    };
    const first = run();
    const second = run();
    expect(hashState(first.game.state)).toBe(hashState(second.game.state));
    const replayed = makeGame({ p1: { hand: [vanguard.id], runes: runes(6) } });
    control(replayed, 0, "p1");
    let state = replayed.state;
    for (const intent of first.intents) state = applyIntent(state, intent, replayed.defs).state;
    expect(hashState(state)).toBe(hashState(first.game.state));
  });
});

describe("Faithful Manufactor: when you play me, play a 1 Might Recruit unit token here", () => {
  it("plays a Recruit in the Base next to it", () => {
    const game = makeGame({ p1: { hand: [manufactor.id], runes: runes(3) } });
    playLegal(game, "p1", manufactor.id);
    game.passBoth();
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(1);
    expect(game.state.players.p1.base).toContain(recruits(game)[0]!.id);
    expect(game.state.players.p1.base).toContain(idOf(game, manufactor.id));
    assertConservation(game.state);
  });

  it("plays the Recruit at the battlefield the Manufactor was played to", () => {
    const game = makeGame({ p1: { hand: [manufactor.id], runes: runes(3) } });
    control(game, 0, "p1");
    playLegal(game, "p1", manufactor.id, { kind: "battlefield", id: field(game, 0) });
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.battlefields[0]!.units).toHaveLength(2);
    expect(game.state.players.p1.base.filter((id) => game.state.cards[id]!.token)).toHaveLength(0);
    assertConservation(game.state);
  });

  it("does not trigger for another unit entering", () => {
    const game = makeGame({
      p1: { base: [manufactor.id], hand: [filler.id], runes: runes(6) },
    });
    playLegal(game, "p1", filler.id);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(0);
  });
});

describe("Noxian Drummer: when I move to a battlefield, play a 1 Might Recruit unit token here", () => {
  const moveTo = (game: Game, index: 0 | 1, unit: CardInstanceId) =>
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: field(game, index) },
    });

  it("plays a Recruit at the battlefield it moved to", () => {
    const game = makeGame({ p1: { base: [drummer.id] } });
    const unit = idOf(game, drummer.id);
    moveTo(game, 0, unit);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.battlefields[0]!.units).toContain(unit);
    expect(recruits(game)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toContain(recruits(game)[0]!.id);
    assertConservation(game.state);
  });

  it("does nothing when it is played, or when it moves back to the Base", () => {
    const game = makeGame({ p1: { hand: [drummer.id], runes: runes(3) } });
    control(game, 0, "p1");
    playLegal(game, "p1", drummer.id, { kind: "battlefield", id: field(game, 0) });
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(0);
    const unit = idOf(game, drummer.id);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "base", seat: "p1" },
    });
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(0);
  });

  it("does not trigger for the other units that move with it", () => {
    const game = makeGame({ p1: { base: [drummer.id, filler.id] } });
    const other = idOf(game, filler.id);
    moveTo(game, 0, other);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(0);
  });
});

describe("Confront: units you play this turn enter ready. Draw 1.", () => {
  const withHand = () =>
    makeGame({
      p1: {
        hand: [confront.id, poro.id, poro.id, manufactor.id],
        mainDeck: [filler.id],
        runes: runes(8),
      },
      p2: { hand: [poro.id], mainDeck: [filler.id, filler.id], runes: runes(4) },
    });
  const unitsOf = (game: Game, defId: string) => cardsOf(game, defId);

  it("draws 1 and makes the units played the same turn enter ready", () => {
    const game = withHand();
    playLegal(game, "p1", confront.id);
    game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(3 + 1);
    playLegal(game, "p1", poro.id);
    expect(
      unitsOf(game, poro.id).find((card) => game.state.players.p1.base.includes(card.id)),
    ).toMatchObject({ exhausted: false });
  });

  it("does not ready a unit played before it", () => {
    const game = withHand();
    playLegal(game, "p1", poro.id);
    const before = unitsOf(game, poro.id).find((c) => game.state.players.p1.base.includes(c.id))!;
    expect(before.exhausted).toBe(true);
    playLegal(game, "p1", confront.id);
    game.passBoth();
    expect(game.state.cards[before.id]!.exhausted).toBe(true);
  });

  it("also readies the units a played unit brings: the Recruit of a Faithful Manufactor", () => {
    const game = withHand();
    playLegal(game, "p1", confront.id);
    game.passBoth();
    playLegal(game, "p1", manufactor.id);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(recruits(game)).toHaveLength(1);
    expect(recruits(game)[0]).toMatchObject({ exhausted: false });
    expect(game.state.cards[idOf(game, manufactor.id)]).toMatchObject({ exhausted: false });
  });

  it("lets the units played the next turn enter exhausted, the opponent's too", () => {
    const game = withHand();
    playLegal(game, "p1", confront.id);
    game.passBoth();
    game.apply({ type: "endTurn", seat: "p1" });
    // The opponent's turn: the window of "this turn" ended, and it was never theirs.
    playLegal(game, "p2", poro.id);
    const theirs = unitsOf(game, poro.id).find((c) => game.state.players.p2.base.includes(c.id))!;
    expect(theirs.exhausted).toBe(true);
    game.apply({ type: "endTurn", seat: "p2" });
    playLegal(game, "p1", poro.id);
    const mine = unitsOf(game, poro.id).find((c) => game.state.players.p1.base.includes(c.id))!;
    expect(mine.exhausted).toBe(true);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = withHand();
      const intents = [playLegal(game, "p1", confront.id).intent];
      intents.push(game.apply({ type: "passPriority", seat: "p1" }).intent);
      intents.push(game.apply({ type: "passPriority", seat: "p2" }).intent);
      intents.push(playLegal(game, "p1", poro.id).intent);
      return { game, intents };
    };
    const first = run();
    let state = withHand().state;
    const { defs: replayDefs } = withHand();
    for (const intent of first.intents) state = applyIntent(state, intent, replayDefs).state;
    expect(hashState(state)).toBe(hashState(first.game.state));
    expect(hashState(run().game.state)).toBe(hashState(first.game.state));
  });
});

describe("Pouty Poro: [Deflect]", () => {
  // With a single unit on the board the engine makes the choice of the target itself.
  const damage = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;

  it("makes the opponent pay 1 Power of any domain more to choose it", () => {
    const game = makeGame({ p1: { hand: ["bolt"] }, p2: { base: [poro.id] } });
    expect(() => game.play("bolt")).toThrow(/Power/);
    expect(game.state.players.p1.hand).toHaveLength(1);
  });

  it("is paid by recycling a rune for its Power, and the spell then deals its damage", () => {
    const game = makeGame({ p1: { hand: ["bolt"], runes: runes(1) }, p2: { base: [poro.id] } });
    const id = idOf(game, poro.id);
    const [paying] = game.state.players.p1.base;
    game.play("bolt", { payWith: [{ runeId: paying!, ability: "recycle" }] });
    game.passBoth();
    expect(damage(game, id)).toBe(1);
    game.expectZone("p1", "trash", ["bolt"]);
  });

  it("costs nothing extra to choose a friendly Pouty Poro", () => {
    const game = makeGame({ p1: { hand: ["bolt"], base: [poro.id] } });
    const id = idOf(game, poro.id);
    game.play("bolt");
    game.passBoth();
    expect(damage(game, id)).toBe(1);
  });

  it("is not charged for an opponent's unit without [Deflect]", () => {
    const game = makeGame({ p1: { hand: ["bolt"] }, p2: { base: [filler.id] } });
    const id = idOf(game, filler.id);
    game.play("bolt");
    game.passBoth();
    expect(damage(game, id)).toBe(1);
  });

  it("charges once for each time it is chosen: two enemy Poros, one chosen, cost [A]", () => {
    const game = makeGame({
      p1: { hand: ["bolt"], runes: runes(1) },
      p2: { base: [poro.id, filler.id] },
    });
    const [paying] = game.state.players.p1.base;
    const id = idOf(game, poro.id);
    game.play("bolt", { payWith: [{ runeId: paying!, ability: "recycle" }] });
    game.decide([id]);
    game.passBoth();
    expect(damage(game, id)).toBe(1);
  });
});

describe("Sneaky Deckhand and Sai Scout: you may play me to an open battlefield", () => {
  const where = (game: Game, defId: string) =>
    legalIntents(game.state, "p1", game.defs)
      .filter((intent) => intent.type === "playCard")
      .filter((intent) => game.state.cards[intent.cardId as CardInstanceId]!.defId === defId)
      .map((intent) => intent.location);

  it.each([
    ["Sneaky Deckhand", deckhand, 3],
    ["Sai Scout", scout, 6],
  ])("%s is offered the Base and every open battlefield", (_name, card, cost) => {
    const game = makeGame({ p1: { hand: [card.id], runes: runes(cost) } });
    expect(where(game, card.id)).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: field(game, 0) },
      { kind: "battlefield", id: field(game, 1) },
    ]);
  });

  it("plays Sneaky Deckhand to an open battlefield, where it enters exhausted", () => {
    const game = makeGame({ p1: { hand: [deckhand.id], runes: runes(3) } });
    playLegal(game, "p1", deckhand.id, { kind: "battlefield", id: field(game, 1) });
    while (game.state.chain.items.length > 0) game.passBoth();
    const unit = idOf(game, deckhand.id);
    expect(game.state.battlefields[1]!.units).toEqual([unit]);
    expect(game.state.cards[unit]).toMatchObject({ exhausted: true, controller: "p1" });
    // Playing to an open battlefield contests it: a Showdown opens, and the player conquers it.
    expect(game.state.showdown).toMatchObject({ battlefield: field(game, 1), kind: "nonCombat" });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    expect(game.state.battlefields[1]).toMatchObject({ controller: "p1" });
    assertConservation(game.state);
  });

  it("plays Sai Scout to an open battlefield; its Vision then looks at the top card and may recycle it", () => {
    const game = makeGame({
      p1: { hand: [scout.id], mainDeck: [filler.id, deckhand.id], runes: runes(6) },
    });
    const top = game.state.players.p1.mainDeck[0]!;
    playLegal(game, "p1", scout.id, { kind: "battlefield", id: field(game, 0) });
    expect(game.state.battlefields[0]!.units).toEqual([idOf(game, scout.id)]);
    game.passBoth();
    // Vision (817.1.b): the owner may pick the card they looked at to recycle it.
    expect(game.state.pendingDecision).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    game.decide([top]);
    while (game.state.chain.items.length > 0) game.passBoth();
    // The recycled card goes to the bottom (a new object, 124): the order flipped.
    game.expectZone("p1", "mainDeck", [deckhand.id, filler.id]);
    assertConservation(game.state);
  });

  it("is not offered a battlefield that is occupied or controlled", () => {
    const occupied = makeGame({
      p1: { hand: [deckhand.id], runes: runes(3) },
      p2: { base: [filler.id] },
    });
    occupied.edit((draft) => {
      moveCard(draft, draft.players.p2.base[0]!, {
        zone: "battlefield",
        battlefield: 0,
        slot: "units",
      });
    });
    expect(where(occupied, deckhand.id)).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: field(occupied, 1) },
    ]);

    const controlled = makeGame({ p1: { hand: [scout.id], runes: runes(6) } });
    control(controlled, 0, "p2");
    expect(where(controlled, scout.id)).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: field(controlled, 1) },
    ]);
  });

  it("rejects a play to an occupied battlefield the player does not control", () => {
    const game = makeGame({ p1: { hand: [deckhand.id], runes: runes(3) } });
    control(game, 0, "p2");
    const cardId = game.state.players.p1.hand[0]!;
    expect(() =>
      game.apply({
        type: "playCard",
        seat: "p1",
        cardId,
        location: { kind: "battlefield", id: field(game, 0) },
        payWith: game.state.players.p1.base
          .slice(0, 3)
          .map((runeId) => ({ runeId, ability: "exhaust" as const })),
      }),
    ).toThrow(IllegalIntentError);
  });

  it("lets a unit without the text play only where the default rules say", () => {
    const game = makeGame({ p1: { hand: [filler.id], runes: runes(6) } });
    expect(where(game, filler.id)).toEqual([{ kind: "base", seat: "p1" }]);
  });
});
