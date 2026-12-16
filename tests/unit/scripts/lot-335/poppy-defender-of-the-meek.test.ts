import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const poppy = def("Poppy - Defender of the Meek");
const defs = defsOf(poppy);

function setPool(game: ReturnType<typeof makeGame>, energy: number, xp: number) {
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
    draft.runePools.p1.power.order = 1;
    draft.players.p1.xp = xp;
  });
}

describe("Poppy - Defender of the Meek: You may spend 3 XP as an additional cost to play me. If you do, I cost [3] less. [Ambush]. [Tank].", () => {
  it("is registered with Ambush, Tank, the optional XP cost and its discount", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Poppy - Defender of the Meek")).toBe(true);
    expect(CARD_SCRIPTS["Poppy - Defender of the Meek"]!.keywords).toContainEqual({
      id: "ambush",
    });
    expect(CARD_SCRIPTS["Poppy - Defender of the Meek"]!.keywords).toContainEqual({
      id: "tank",
    });
    expect(CARD_SCRIPTS["Poppy - Defender of the Meek"]!.additionalCosts).toEqual([
      {
        id: "xp",
        optional: true,
        cost: { spendXp: 3 },
        paid: [{ discount: { amount: 3 } }],
      },
    ]);
  });

  it("spends 3 XP to reduce its Energy cost by 3", () => {
    const game = makeGame({ p1: { hand: [poppy.id] } }, defs);
    setPool(game, 3, 3);
    game.play(poppy.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order).toBe(0);
    expect(namedIn(game, "p1", "base", poppy.id)).toHaveLength(1);
  });

  it("pays the full cost without XP, and rejects when 3 Energy needs the discount", () => {
    const full = makeGame({ p1: { hand: [poppy.id] } }, defs);
    setPool(full, 6, 0);
    full.play(poppy.id);
    expect(full.state.pendingDecision).toBeNull();
    resolveAll(full);
    expect(full.state.runePools.p1.energy).toBe(0);
    expect(namedIn(full, "p1", "base", poppy.id)).toHaveLength(1);

    const short = makeGame({ p1: { hand: [poppy.id] } }, defs);
    setPool(short, 3, 2);
    expect(rejectionOf(() => short.play(poppy.id)).code).toBe("cannot_pay_cost");
    expect(short.state.players.p1.xp).toBe(2);
    expect(namedIn(short, "p1", "hand", poppy.id)).toHaveLength(1);
  });
});
