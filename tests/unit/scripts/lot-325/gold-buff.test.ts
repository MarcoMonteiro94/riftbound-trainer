import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const card = free("Gold // Buff");
const defs = defsOf(card);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "add",
  });
}

describe("Gold // Buff: Kill this, :rb_exhaust:: [Reaction] — [Add] :rb_rune_rainbow:.", () => {
  it("is registered with the Reaction Add ability and its kill/exhaust cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gold // Buff")).toBe(true);
    expect(CARD_SCRIPTS["Gold // Buff"]!.abilities[0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { killSelf: true, exhaustSelf: true },
      effect: { kind: "add", power: ["A"] },
    });
  });

  it("kills itself and adds 1 universal Power", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    activate(game, gear!);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", card.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", card.id)).toHaveLength(1);
    expect(game.state.runePools.p1.universal).toBe(1);
  });

  it("cannot be activated when it already left the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    activate(game, gear!);
    resolveAll(game);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("card_not_found");
  });
});
