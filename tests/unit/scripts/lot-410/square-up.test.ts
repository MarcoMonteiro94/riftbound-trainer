import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  answerOffer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  type Game,
} from "./helpers";

const square = def("Square Up");
const unitDef = free("Vanguard Sergeant");
const filler = free("Gust");
const defs = defsOf(square, unitDef, filler);

function makeGameWith(setup: Parameters<typeof makeGame>[0]) {
  const game = makeGame(
    {
      p1: {
        mainDeck: Array<string>(8).fill(filler.id),
        ...setup.p1,
      },
      p2: { mainDeck: Array<string>(8).fill(filler.id), ...setup.p2 },
    },
    defs,
  );
  game.edit((draft) => {
    draft.runePools.p1.energy = 4;
  });
  return game;
}

function assaultOf(game: Game, id: CardInstanceId): number {
  const keyword = keywordsOf(game.state, game.defs, id, DEFAULT_RULES.effectProviders).find(
    (candidate) => candidate.id === "assault",
  );
  return typeof keyword?.value === "number" ? keyword.value : 0;
}

describe("Square Up: [Repeat] — Discard 1. Give a unit [Assault 4] this turn.", () => {
  it("is registered with a Repeat cost paid by discarding and Assault 4 this turn", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Square Up")).toBe(true);
    expect(CARD_SCRIPTS["Square Up"]!.keywords).toEqual([
      { id: "repeat", value: { discard: { count: 1 } } },
    ]);
  });

  it("paid, discards 1 and executes the effect twice, choosing the target again", () => {
    const game = makeGameWith({
      p1: { hand: [square.id, filler.id], base: [unitDef.id, unitDef.id] },
    });
    const [first, second] = namedIn(game, "p1", "base", unitDef.id);
    game.play(square.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    answer(game, [first!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    expect(game.state.pendingDecision!.params).toMatchObject({
      keyword: "repeat",
      cost: { energy: 4, power: [] },
    });
    game.apply(answerOffer(game, true));
    expect(game.state.runePools.p1.energy).toBe(0);
    // The spell resolves; the Repeat asks for the target again.
    while (game.state.pendingDecision === null && game.state.chain.items.length > 0) {
      game.passBoth();
    }
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
    });
    answer(game, [second!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", filler.id)).toHaveLength(1);
    expect(assaultOf(game, first!)).toBe(4);
    expect(assaultOf(game, second!)).toBe(4);
  });

  it("declined, executes once and keeps the card in hand", () => {
    const game = makeGameWith({
      p1: { hand: [square.id, filler.id], base: [unitDef.id] },
    });
    const [target] = namedIn(game, "p1", "base", unitDef.id);
    game.play(square.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, false);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
    expect(assaultOf(game, target!)).toBe(4);
  });

  it("without a card in hand to discard, Repeat is not offered", () => {
    const game = makeGameWith({
      p1: { hand: [square.id], base: [unitDef.id] },
    });
    const [target] = namedIn(game, "p1", "base", unitDef.id);
    game.play(square.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(assaultOf(game, target!)).toBe(4);
  });

  it("two Repeat costs paid with Discard 1 need two different cards", () => {
    const doubled: CardDefinition = {
      id: "double-discard",
      name: "Double Discard",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const script = {
      name: "Double Discard",
      abilities: [],
      keywords: [
        { id: "repeat", value: { discard: { count: 1 } } },
        { id: "repeat", value: { discard: { count: 1 } } },
      ],
      effect: { kind: "draw", amount: 1 },
    };
    const game = makeGame(
      {
        p1: {
          hand: [doubled.id, filler.id, filler.id],
          mainDeck: Array<string>(8).fill(filler.id),
        },
        p2: { mainDeck: Array<string>(8).fill(filler.id) },
      },
      { ...defs, [doubled.id]: doubled },
      [script],
    );
    const [firstOffer] = namedIn(game, "p1", "hand", filler.id);
    game.play(doubled.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    answer(game, [firstOffer!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    // The second Repeat cannot reuse the first card: only one card is left, so
    // it is picked on its own and the second yes/no comes straight away.
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    expect(game.state.pendingDecision!.options).toContain(true);
    answer(game, true);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", filler.id)).toHaveLength(2);
  });

  it("offers only hand cards to discard and rejects an invalid choice", () => {
    const game = makeGameWith({
      p1: { hand: [square.id, filler.id, filler.id], base: [unitDef.id] },
    });
    const [outOfHand] = namedIn(game, "p1", "mainDeck", filler.id);
    game.play(square.id);
    // The single unit target is chosen on its own; the discard choice remains.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const discardOptions = optionsOf(game);
    expect(discardOptions).toHaveLength(2);
    expect(discardOptions.every((id) => game.state.players.p1.hand.includes(id))).toBe(true);
    const before = JSON.stringify(game.state as GameState);
    expect(() => game.decide([outOfHand!])).toThrow();
    expect(JSON.stringify(game.state)).toBe(before);
  });
});
