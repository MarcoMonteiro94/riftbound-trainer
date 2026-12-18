import { describe, expect, it } from "vitest";
import { fullBoardPreview, withHandSizes } from "@/lib/sim/client/fixtures/table-previews";

describe("withHandSizes (#747)", () => {
  const base = fullBoardPreview();
  const total = (state: typeof base.state, seat: "p1" | "p2") =>
    state.players[seat].hand.length + state.players[seat].mainDeck.length;

  it("grows the hand from the top of the Main Deck and keeps every card", () => {
    const { state } = withHandSizes(base, { p1: 20 });
    expect(state.players.p1.hand).toHaveLength(20);
    expect(total(state, "p1")).toBe(total(base.state, "p1"));
    expect(state.players.p2.hand).toEqual(base.state.players.p2.hand);
  });

  it("shrinks the hand back into the Main Deck", () => {
    const { state } = withHandSizes(base, { p1: 3 });
    expect(state.players.p1.hand).toHaveLength(3);
    expect(total(state, "p1")).toBe(total(base.state, "p1"));
  });

  it("ignores a negative or fractional size", () => {
    expect(withHandSizes(base, { p1: -1 }).state.players.p1.hand).toHaveLength(12);
    expect(withHandSizes(base, { p1: 2.5 }).state.players.p1.hand).toHaveLength(12);
  });
});
