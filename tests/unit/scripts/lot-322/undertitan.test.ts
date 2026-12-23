import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const titan = free("Undertitan");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");

const reveal = {
  id: "revealTop",
  name: "Reveal Top",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "reveal", amount: 1 },
} satisfies CardDefinition;
const revealScript = {
  name: "Reveal Top",
  abilities: [],
  effect: { kind: "reveal", amount: 1 },
};
const lookReveal = {
  id: "lookReveal",
  name: "Look Reveal",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 1, bind: "looked" },
      { kind: "moveLooked", target: { bound: "looked" }, to: "hand", reveal: true },
    ],
  },
} satisfies CardDefinition;
const untilReveal = {
  id: "untilReveal",
  name: "Until Reveal",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "revealUntil", filter: { type: "unit" }, rest: "leave" },
} satisfies CardDefinition;
const targetReveal = {
  id: "targetReveal",
  name: "Target Reveal",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 1, bind: "looked" },
      { kind: "reveal", target: { bound: "looked" } },
    ],
  },
} satisfies CardDefinition;
const handReveal = {
  id: "handReveal",
  name: "Hand Reveal",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "revealHand", who: "you" },
} satisfies CardDefinition;
const defs = defsOf(
  titan,
  sergeant,
  poro,
  gust,
  reveal,
  lookReveal,
  untilReveal,
  targetReveal,
  handReveal,
);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Undertitan: When you play me, give your other units +2 Might this turn. As I'm revealed from your deck, Add [2].", () => {
  it("is registered with the play trigger and the reveal replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Undertitan")).toBe(true);
    expect(CARD_SCRIPTS["Undertitan"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "giveMight",
          target: { type: "unit", controller: "friendly", self: false },
          amount: 2,
          duration: "thisTurn",
        },
      },
      {
        kind: "replacement",
        event: "reveal",
        filter: { self: true, from: "mainDeck" },
        mode: "as",
        replaceWith: [{ kind: "add", energy: 2 }],
      },
    ]);
  });

  it("gives your other units +2 Might this turn, not itself nor enemy units, and expires", () => {
    const game = makeGame(
      {
        p1: {
          hand: [titan.id],
          base: [sergeant.id, poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(titan.id);
    resolveAll(game);
    const [self] = namedIn(game, "p1", "base", titan.id);
    expect(mightOf(game, sergeantId!)).toBe(6);
    expect(mightOf(game, poroId!)).toBe(4);
    expect(mightOf(game, self!)).toBe(5);
    expect(mightOf(game, enemy!)).toBe(4);

    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    expect(mightOf(game, sergeantId!)).toBe(4);
    expect(mightOf(game, poroId!)).toBe(2);
  });

  it("adds [2] only when Undertitan itself is revealed from the deck", () => {
    const hit = makeGame(
      { p1: { hand: [reveal.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
      [revealScript],
    );
    const top = hit.state.players.p1.mainDeck[0]!;
    hit.edit((draft) => {
      draft.cards[top]!.defId = titan.id;
    });
    hit.play(reveal.id);
    resolveAll(hit);
    expect(hit.state.runePools.p1.energy).toBe(2);

    const miss = makeGame(
      { p1: { hand: [reveal.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
      [revealScript],
    );
    miss.play(reveal.id);
    resolveAll(miss);
    expect(miss.state.runePools.p1.energy).toBe(0);
  });

  it("adds [2] when moveLooked reveals Undertitan from the deck, exactly once", () => {
    const game = makeGame({ p1: { hand: [lookReveal.id], mainDeck: [titan.id, gust.id] } }, defs);
    game.play(lookReveal.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.players.p1.hand.some((id) => game.state.cards[id]?.defId === titan.id)).toBe(
      true,
    );
  });

  it("adds [2] when revealUntil reveals Undertitan from the deck, exactly once", () => {
    const game = makeGame({ p1: { hand: [untilReveal.id], mainDeck: [titan.id, gust.id] } }, defs);
    game.play(untilReveal.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
  });

  it("adds [2] for a reveal step with a target in the deck", () => {
    const game = makeGame({ p1: { hand: [targetReveal.id], mainDeck: [titan.id, gust.id] } }, defs);
    game.play(targetReveal.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
  });

  it("does not add Energy when Undertitan is revealed from the hand", () => {
    const game = makeGame({ p1: { hand: [handReveal.id, titan.id], mainDeck: [gust.id] } }, defs);
    game.play(handReveal.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
  });
});
