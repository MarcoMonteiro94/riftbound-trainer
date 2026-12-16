import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const strike = def("Ruthless Strike");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(strike, sergeant, poro);

function stage(atBattlefield: boolean) {
  const game = makeGame({ p1: { hand: [strike.id, poro.id] }, p2: { base: [sergeant.id] } }, defs);
  const [enemy] = namedIn(game, "p2", "base", sergeant.id);
  if (atBattlefield) placeAt(game, 0, "p2", [enemy!]);
  setPool(game, 3);
  return { game, enemy: enemy! };
}

describe("Ruthless Strike: may discard 1 as an additional cost; deal 3 to a unit at a battlefield, or 5 if paid.", () => {
  it("is registered with the optional discard and the conditional damage", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ruthless Strike")).toBe(true);
    expect(CARD_SCRIPTS["Ruthless Strike"]!.additionalCosts).toMatchObject([
      { id: "discard", optional: true, cost: { discard: { count: 1 } } },
    ]);
  });

  it("pays the discard to deal 5 instead of 3", () => {
    const { game: paid, enemy } = stage(true);
    paid.play(strike.id);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(paid, true);
    resolveAll(paid);
    expect(namedIn(paid, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(paid.state.cards[enemy]).toBeUndefined();
    expect(namedIn(paid, "p1", "trash", poro.id)).toHaveLength(1);
    expect(paid.state.runePools.p1.energy).toBe(0);

    const { game: unpaid, enemy: enemy2 } = stage(true);
    unpaid.play(strike.id);
    answer(unpaid, false);
    resolveAll(unpaid);
    expect(unpaid.state.cards[enemy2]!.damage).toBe(3);
    expect(namedIn(unpaid, "p1", "hand", poro.id)).toHaveLength(1);
  });

  it("does not offer the discard when there is no other card in hand", () => {
    const game = makeGame({ p1: { hand: [strike.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 3);
    game.play(strike.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(3);
  });

  it("requires a unit at a battlefield as its target", () => {
    const { game } = stage(false);
    expect(rejectionOf(() => game.play(strike.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", strike.id)).toHaveLength(1);
  });
});
