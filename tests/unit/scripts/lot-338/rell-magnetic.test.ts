import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
} from "./helpers";

const rell = free("Rell - Magnetic");
const poro = free("Daring Poro");
const brutalizer = def("Brutalizer");
const sword = def("B.F. Sword");
const defs = defsOf(rell, poro, brutalizer, sword);

function attackWith(hand: string[]) {
  const game = makeGame({ p1: { hand, base: [rell.id] }, p2: { base: [poro.id] } }, defs);
  const [rellId] = namedIn(game, "p1", "base", rell.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  placeAt(game, 0, "p2", [enemy!]);
  attack(game, [rellId!], 0);
  return { game, rellId: rellId! };
}

describe("Rell - Magnetic: [Tank]. When I attack, may play a cheap Equipment ignoring its cost and attach it to me", () => {
  it("is registered with Tank and the optional attack trigger", () => {
    expect(CARD_SCRIPTS["Rell - Magnetic"]!.keywords).toEqual([{ id: "tank" }]);
    const { game, rellId } = attackWith([brutalizer.id]);
    expect(
      keywordsOf(game.state, game.defs, rellId, DEFAULT_RULES.effectProviders).some(
        (keyword) => keyword.id === "tank",
      ),
    ).toBe(true);
  });

  it("accepts to play the Equipment ignoring its cost and attach it to Rell", () => {
    const { game, rellId } = attackWith([brutalizer.id]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    resolveAll(game);
    const gear = Object.values(game.state.cards).find((card) => card.defId === brutalizer.id)!;
    expect(gear.attachedTo).toBe(rellId);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("declining leaves the Equipment in hand and unattached", () => {
    const { game } = attackWith([brutalizer.id]);
    answer(game, false);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", brutalizer.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", brutalizer.id)).toHaveLength(0);
  });

  it("does not offer or play an Equipment whose Energy cost is more than 2", () => {
    const { game } = attackWith([sword.id]);
    if (game.state.pendingDecision?.kind === "yesNo") answer(game, true);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", sword.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sword.id)).toHaveLength(0);
  });
});
