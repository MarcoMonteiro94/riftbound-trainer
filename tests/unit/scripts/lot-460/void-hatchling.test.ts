import { describe, expect, it } from "vitest";
import {
  applyIntent,
  hashState,
  projectState,
  type CardDefinition,
  type GameState,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  passUntilDecision,
  resolveAll,
} from "./helpers";

const hatchling = free("Void Hatchling");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");

const REVEAL_TWO: CardDefinition = {
  id: "reveal-two",
  name: "Reveal Two",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const REVEAL_SCRIPT = {
  name: "Reveal Two",
  abilities: [],
  effect: { kind: "reveal", amount: 2, bind: "revealed" },
};
const defs = defsOf(hatchling, poro, sergeant, gust, REVEAL_TWO);

function stage(
  options: { hatchling?: boolean; deck?: readonly string[]; seat?: "p1" | "p2" } = {},
) {
  const seat = options.seat ?? "p1";
  const game = makeGame(
    {
      p1: {
        base: options.hatchling === false ? [] : [hatchling.id],
        hand: seat === "p1" ? [REVEAL_TWO.id] : [],
        mainDeck: options.deck ?? [poro.id, sergeant.id, gust.id, poro.id, gust.id],
      },
      p2: {
        hand: seat === "p2" ? [REVEAL_TWO.id] : [],
        mainDeck: seat === "p2" ? [gust.id, poro.id, gust.id, poro.id, gust.id] : [],
      },
    },
    defs,
    [REVEAL_SCRIPT],
  );
  if (seat === "p2") {
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
  }
  return game;
}

describe("Void Hatchling: if you would reveal cards from a deck, look at the top card first, may recycle it, then reveal those cards.", () => {
  it("is registered as an as replacement of the deck reveal with an optional recycle", () => {
    expect(CARD_SCRIPTS["Void Hatchling"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "revealFromDeck",
      condition: { kind: "eventPlayerIs", player: "you" },
      mode: "as",
      replaceWith: [
        { kind: "look", amount: 1, bind: "first" },
        { kind: "if", then: { kind: "may", step: { kind: "recycle" } } },
      ],
    });
  });

  it("declining the recycle reveals the top 2 cards unchanged", () => {
    const game = stage({ deck: [poro.id, sergeant.id, gust.id, poro.id, gust.id] });
    game.play(REVEAL_TWO.id);
    passUntilDecision(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    driveWith(game, () => {
      throw new Error("Unexpected decision");
    });
    const deck = game.state.players.p1.mainDeck;
    expect(deck.map((id) => game.state.cards[id]!.defId)).toEqual([
      poro.id,
      sergeant.id,
      gust.id,
      poro.id,
      gust.id,
    ]);
  });

  it("recycling the first card puts it on the bottom, then reveals the next 2 cards", () => {
    const game = stage({ deck: [poro.id, sergeant.id, gust.id, poro.id, gust.id] });
    game.play(REVEAL_TWO.id);
    passUntilDecision(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    driveWith(game, () => {
      throw new Error("Unexpected decision");
    });
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(5);
    expect(deck.map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
      gust.id,
      poro.id,
      gust.id,
      poro.id,
    ]);
  });

  it("only the controller's reveals are replaced: the opponent's reveal asks nothing", () => {
    const game = stage({ seat: "p2", deck: [gust.id, poro.id, gust.id, poro.id, gust.id] });
    game.play(REVEAL_TWO.id, { seat: "p2" });
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    const deck = game.state.players.p2.mainDeck;
    expect(deck.map((id) => game.state.cards[id]!.defId)).toEqual([
      gust.id,
      poro.id,
      gust.id,
      poro.id,
      gust.id,
    ]);
  });

  it("keeps the looked card private until the decision is answered and reveals publicly after it", () => {
    const game = stage({ deck: [poro.id, sergeant.id, gust.id, poro.id, gust.id] });
    game.play(REVEAL_TWO.id);
    passUntilDecision(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    const opponent = projectState(game.state, "p2");
    const topId = game.state.players.p1.mainDeck[0]!;
    expect(opponent.cards[topId]).toBeUndefined();
    expect(namedIn(game, "p1", "base", hatchling.id)).toHaveLength(1);
  });

  it("replays the same state after answering the replacement's may from a JSON-restored state", () => {
    const game = stage({ deck: [poro.id, sergeant.id, gust.id, poro.id, gust.id] });
    game.play(REVEAL_TWO.id);
    passUntilDecision(game);
    const decision = game.state.pendingDecision!;
    const restored = JSON.parse(JSON.stringify(game.state)) as GameState;
    const direct = game.decide(true).state;
    const replayed = applyIntent(
      restored,
      { type: "decide", seat: decision.seat, decisionId: decision.id, answer: true },
      game.defs,
    ).state;
    expect(hashState(replayed)).toBe(hashState(direct));
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage({ deck: [poro.id, sergeant.id, gust.id, poro.id, gust.id] });
      game.play(REVEAL_TWO.id);
      passUntilDecision(game);
      game.decide(true);
      driveWith(game, () => {
        throw new Error("Unexpected decision");
      });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
