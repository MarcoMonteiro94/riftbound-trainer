import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const detonate = free("Detonate");
const atlas = free("World Atlas");
const gust = free("Gust");
const defs = defsOf(detonate, atlas, gust);

const trashOf = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "trash", atlas.id);

function castOn(game: Game, target: string) {
  game.play(detonate.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Detonate: Kill a gear. Its controller draws 2.", () => {
  it("is registered with the gear target and controller draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Detonate")).toBe(true);
    expect(CARD_SCRIPTS["Detonate"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
        { kind: "if" },
      ],
    });
  });

  it("kills an enemy gear and its controller (the opponent) draws 2", () => {
    const game = makeGame(
      {
        p1: { hand: [detonate.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: {
          base: [atlas.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
      },
      defs,
    );
    const [gear] = namedIn(game, "p2", "base", atlas.id);
    const p1Hand = game.state.players.p1.hand.length;
    castOn(game, gear!);
    expect(trashOf(game, "p2")).toHaveLength(1);
    expect(namedIn(game, "p2", "base", atlas.id)).toHaveLength(0);
    expect(game.state.players.p2.hand).toHaveLength(2);
    expect(game.state.players.p1.hand).toHaveLength(p1Hand - 1);
  });

  it("kills a friendly gear and its controller (you) draws 2", () => {
    const game = makeGame(
      {
        p1: {
          hand: [detonate.id],
          base: [atlas.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", atlas.id);
    castOn(game, gear!);
    expect(trashOf(game, "p1")).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(2);
    expect(game.state.players.p2.hand).toHaveLength(0);
  });

  it("rejects a play with no gear on the board", () => {
    const game = makeGame({ p1: { hand: [detonate.id] } }, defs);
    expect(rejectionOf(() => game.play(detonate.id)).code).toBe("no_legal_targets");
  });
});
