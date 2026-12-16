import { describe, expect, it } from "vitest";
import {
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  chaosRune,
} from "../lot-317/helpers";

const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(free("Ruined Monastery"), sergeant, gust, chaosRune);

function conquer(accept: boolean) {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        hand: [gust.id],
        runeDeck: Array<string>(2).fill(chaosRune.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Ruined Monastery", null);
  const [mine] = namedIn(game, "p1", "base", sergeant.id);
  conquerWith(game, [mine!], 0);
  for (let guard = 0; guard < 20; guard++) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      if (game.state.chain.items.length === 0) break;
      game.passBoth();
      continue;
    }
    if (decision.kind === "yesNo") game.decide(accept);
    else game.decide([(decision.options as readonly string[])[0]!]);
  }
  settle(game);
  resolveAll(game);
  return game;
}

describe("Ruined Monastery: When you conquer here, you may discard 1 and channel 1 rune exhausted.", () => {
  it("discards a card and channels an exhausted rune when accepted", () => {
    const game = conquer(true);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
  });
  it("does nothing when declined", () => {
    const game = conquer(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(2);
  });
});
