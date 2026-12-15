import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const tree = free("The Papertree");
const unit = free("Vanguard Sergeant");
const rune = free("Fury Rune");
const gust = free("Gust");
const defs = defsOf(tree, unit, rune, gust);

function hold() {
  const game = makeGame(
    {
      p1: {
        base: [unit.id],
        runeDeck: Array<string>(8).fill(rune.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { runeDeck: Array<string>(8).fill(rune.id), mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "The Papertree", "p1");
  const [mine] = namedIn(game, "p1", "base", unit.id);
  placeAt(game, 0, "p1", [mine!]);
  const runeDeck = (game: ReturnType<typeof makeGame>, seat: "p1" | "p2") =>
    game.state.players[seat].runeDeck.length;
  const before = { p1: runeDeck(game, "p1"), p2: runeDeck(game, "p2") };
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  for (let guard = 0; guard < 40; guard++) {
    if (game.state.pendingDecision !== null) throw new Error("Unexpected decision");
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  return { game, before };
}

const channeled = (game: ReturnType<typeof makeGame>, seat: "p1" | "p2") =>
  namedIn(game, seat, "base", rune.id).filter((id) => game.state.cards[id]!.exhausted);

describe("The Papertree: When you hold here, each player channels 1 rune exhausted.", () => {
  it("is registered with the hold trigger and channels for both players", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "The Papertree")).toBe(true);
    expect(CARD_SCRIPTS["The Papertree"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "channel", amount: 1, exhausted: true, player: "you" },
          { kind: "channel", amount: 1, exhausted: true, player: "opponent" },
        ],
      },
    });
  });

  it("channels 1 exhausted rune for each player", () => {
    const { game, before } = hold();
    expect(channeled(game, "p1")).toHaveLength(1);
    expect(channeled(game, "p2")).toHaveLength(1);
    expect(game.state.players.p1.runeDeck.length).toBeLessThan(before.p1);
    expect(game.state.players.p2.runeDeck.length).toBeLessThan(before.p2);
  });

  it("does not trigger when the opponent holds", () => {
    const game = makeGame(
      {
        p1: {
          base: [unit.id],
          runeDeck: Array<string>(8).fill(rune.id),
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { runeDeck: Array<string>(8).fill(rune.id), mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "The Papertree", "p2");
    const [mine] = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p2", [mine!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(channeled(game, "p1")).toHaveLength(0);
    expect(channeled(game, "p2")).toHaveLength(0);
  });
});
