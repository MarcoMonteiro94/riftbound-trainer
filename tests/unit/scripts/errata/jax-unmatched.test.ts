/** #1405: Jax - Unmatched gives Quick-Draw to your Equipment everywhere, not only in hand. */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, probe, settle, toTrash } from "./helpers";

const jax = free("Jax - Unmatched");
const sword = free("B.F. Sword");
const sergeant = free("Vanguard Sergeant");
const salvaged = probe("Play Sword", {
  kind: "playCardFrom",
  from: "trash",
  filter: { name: "B.F. Sword" },
  cost: { ignore: { all: true } },
  location: "base",
});

describe("Jax - Unmatched", () => {
  it("attaches, through Quick-Draw, an Equipment played from the trash", () => {
    const game = makeGame(
      { p1: { hand: [salvaged.def.id, sword.id], base: [jax.id, sergeant.id] } },
      defsOf(jax, sword, sergeant, salvaged.def),
      [salvaged.script],
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    toTrash(game, namedIn(game, "p1", "hand", sword.id)[0]!, "p1");
    game.play(salvaged.def.id);
    for (let guard = 0; guard < 10; guard += 1) {
      settle(game);
      const decision = game.state.pendingDecision;
      if (decision === null) break;
      const options = decision.options as string[];
      game.decide([options.includes(other!) ? other! : options[0]!]);
    }
    const [gear] = namedIn(game, "p1", "base", sword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(other);
  });
});
