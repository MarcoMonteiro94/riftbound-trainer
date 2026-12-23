import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const up = free("Up from the Deep");
const real = def("Up from the Deep");
const defs = defsOf(up);
const realDefs = defsOf(real);

describe("Up from the Deep: Play two 1 Might Tentacle unit tokens from Bilgewater. [Flow] [3].", () => {
  it("is registered with Flow [3] and two Tentacle tokens", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Up from the Deep")).toBe(true);
    expect(CARD_SCRIPTS["Up from the Deep"]!.keywords).toEqual([
      { id: "flow", value: { energy: 3 } },
    ]);
    expect(CARD_SCRIPTS["Up from the Deep"]!.effect).toEqual({
      kind: "playToken",
      token: "Tentacle",
      count: 2,
      location: "chosen",
    });
  });

  it("plays two 1 Might Tentacle unit tokens to your Base", () => {
    const game = makeGame({ p1: { hand: [up.id] } }, defs);
    game.play(up.id);
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const tokens = namedIn(game, "p1", "base", "token:Tentacle");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.state.cards[token]).toMatchObject({ token: true, controller: "p1" });
      expect(game.defs["token:Tentacle"]).toMatchObject({
        type: "unit",
        might: 1,
        tags: ["Bilgewater"],
      });
    }
  });

  it("is playable from the trash for its Flow cost and is banished afterwards", () => {
    const game = makeGame({ p1: { hand: [up.id] } }, realDefs);
    const [spell] = namedIn(game, "p1", "hand", real.id);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
      draft.runePools.p1.energy = 3;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", "token:Tentacle")).toHaveLength(2);
    expect(namedIn(game, "p1", "banishment", real.id)).toHaveLength(1);
  });
});
