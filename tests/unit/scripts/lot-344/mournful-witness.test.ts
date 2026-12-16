import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, makeGame, mightOf, namedIn, placeAt, runCombat } from "./helpers";

const witness = free("Mournful Witness");
const weak = dummy("weak", 1);
const strong = dummy("strong", 6);
const big = dummy("big", 9);
const defs = defsOf(witness, weak, strong, big);

describe("Mournful Witness: When a combat that I was in ends, empower me. [Empowered] I have +2 Might.", () => {
  it("is registered with the combat end trigger and the Empowered +2 Might", () => {
    expect(CARD_SCRIPTS["Mournful Witness"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatEnded", filter: { self: true } },
      effect: { kind: "empower", target: "self" },
    });
    expect(CARD_SCRIPTS["Mournful Witness"]!.keywords).toEqual([
      expect.objectContaining({
        id: "empowered",
        ability: {
          id: "empoweredMight",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "modifyMight", amount: 2 },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      }),
    ]);
  });

  it("empowers and gains +2 Might when it survives a combat", () => {
    const game = makeGame({ p1: { base: [witness.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", witness.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(mightOf(game, id!)).toBe(2);
    runCombat(game, [id!], 0);
    expect(game.state.cards[id!]!.empowered).toBe(true);
    expect(mightOf(game, id!)).toBe(4);
  });

  it("does not trigger when it is not in the combat", () => {
    const game = makeGame({ p1: { base: [witness.id, strong.id] }, p2: { base: [weak.id] } }, defs);
    const [witnessId] = namedIn(game, "p1", "base", witness.id);
    const [attacker] = namedIn(game, "p1", "base", strong.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [attacker!], 0);
    expect(game.state.cards[witnessId!]!.empowered ?? false).toBe(false);
    expect(mightOf(game, witnessId!)).toBe(2);
  });

  it("does not trigger when it dies in the combat", () => {
    const game = makeGame({ p1: { base: [witness.id] }, p2: { base: [big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", witness.id);
    const [enemy] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0);
    expect(namedIn(game, "p1", "base", witness.id)).toHaveLength(0);
    expect(game.state.pendingDecision).toBeNull();
  });
});
