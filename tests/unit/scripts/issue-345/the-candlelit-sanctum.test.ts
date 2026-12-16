import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  settle,
  type Game,
} from "./helpers";

const sanctum = free("The Candlelit Sanctum");
const unit = free("Vanguard Sergeant");
const gust = free("Gust");
const poro = free("Daring Poro");
const incinerate = free("Incinerate");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(sanctum, unit, gust, poro, incinerate, sergeant);

function conquer(deck: readonly string[], index: 0 | 1 = 0) {
  const game = makeGame(
    {
      p1: {
        base: [unit.id],
        mainDeck: deck,
      },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "The Candlelit Sanctum", null);
  if (index === 1) becomeField(game, 1, "Vanguard Sergeant", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  conquerWith(game, [mine!], index);
  settle(game);
  return game;
}

function drive(game: Game, pick: (ids: readonly string[]) => readonly string[]) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [...pick(decision.options as string[])];
    if (decision.kind === "orderItems") return [...(decision.options as string[])];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("The Candlelit Sanctum: When you conquer here, look at top two; may recycle one or both; put those you don't back in any order.", () => {
  it("is registered with the conquer-here trigger and the look/recycle/top steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "The Candlelit Sanctum")).toBe(true);
    expect(CARD_SCRIPTS["The Candlelit Sanctum"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 2 },
          { kind: "chooseFromLooked", count: "anyNumber" },
          { kind: "recycle" },
          { kind: "moveLooked", to: "top" },
        ],
      },
    });
  });

  it("recycles one looked card and puts the other back on top", () => {
    const game = conquer([gust.id, poro.id, incinerate.id, sergeant.id, gust.id]);
    const looked = game.state.players.p1.mainDeck.slice(0, 2) as string[];
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 2 },
    });
    drive(game, () => [looked[0]!]);
    expect(
      game.state.players.p1.mainDeck[0] &&
        game.state.cards[game.state.players.p1.mainDeck[0]!]!.defId,
    ).toBe(poro.id);
    const bottom = game.state.players.p1.mainDeck.at(-1)!;
    expect(game.state.cards[bottom]!.defId).toBe(gust.id);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("recycles none and orders both cards back on top", () => {
    const game = conquer([gust.id, poro.id, incinerate.id, sergeant.id, gust.id]);
    const orders: string[][] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      if (decision.kind === "orderItems") {
        orders.push(decision.options as string[]);
        return [...(decision.options as string[])].reverse();
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(orders).toHaveLength(1);
    expect(
      game.state.players.p1.mainDeck.slice(0, 2).map((id) => game.state.cards[id]!.defId),
    ).toEqual([poro.id, gust.id]);
  });

  it("recycles both looked cards and leaves the rest of the deck on top", () => {
    const game = conquer([gust.id, poro.id, incinerate.id, sergeant.id, gust.id]);
    drive(game, (options) => [...options]);
    expect(
      game.state.players.p1.mainDeck.slice(0, 3).map((id) => game.state.cards[id]!.defId),
    ).toEqual([incinerate.id, sergeant.id, gust.id]);
    expect(
      new Set(game.state.players.p1.mainDeck.slice(3).map((id) => game.state.cards[id]!.defId)),
    ).toEqual(new Set([gust.id, poro.id]));
  });

  it("does not trigger when a different battlefield is conquered", () => {
    const game = conquer([gust.id, poro.id, incinerate.id, sergeant.id, gust.id], 1);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });
});
