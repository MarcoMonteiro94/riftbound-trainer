import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn } from "./helpers";

const hound = free("Eager Drakehound");
const defs = defsOf(hound);

describe("Eager Drakehound: I enter ready.", () => {
  it("is registered with the enters-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eager Drakehound")).toBe(true);
    expect(CARD_SCRIPTS["Eager Drakehound"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters ready when played", () => {
    const game = makeGame({ p1: { hand: [hound.id] } }, defs);
    game.play(hound.id);
    const [unit] = namedIn(game, "p1", "base", hound.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });
});
