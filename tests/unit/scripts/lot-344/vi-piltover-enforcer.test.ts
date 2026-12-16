import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, makeGame, namedIn, placeAt, runCombat } from "./helpers";

const vi = free("Vi - Piltover Enforcer");
const weak = dummy("weak", 1);
const poro = free("Daring Poro");

function stage(might = 6) {
  const big = dummy("big-attacker", might);
  const withBig = defsOf(vi, big, weak, poro);
  const game = makeGame(
    {
      p1: { legend: vi.id, base: [big.id, poro.id] },
      p2: { base: [weak.id] },
    },
    withBig,
  );
  const legend = game.state.players.p1.legendZone[0]!;
  const [unit] = namedIn(game, "p1", "base", big.id);
  const [ready] = namedIn(game, "p1", "base", poro.id);
  const [enemy] = namedIn(game, "p2", "base", weak.id);
  placeAt(game, 0, "p2", [enemy!]);
  game.edit((draft) => {
    draft.cards[ready!]!.exhausted = true;
  });
  return { game, legend, unit: unit!, ready: ready!, defs: withBig };
}

describe("Vi - Piltover Enforcer: When you conquer with 3+ excess damage, may exhaust me to ready a unit.", () => {
  it("is registered with the optional exhaust-self trigger", () => {
    expect(CARD_SCRIPTS["Vi - Piltover Enforcer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      optional: true,
      cost: { exhaustSelf: true },
    });
  });

  it("exhausts Vi to ready a unit after conquering with 3+ excess damage", () => {
    const { game, legend, unit, ready } = stage(6);
    runCombat(game, [unit], 0, { yesNo: () => true, pick: () => [ready] });
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.cards[ready]!.exhausted).toBe(false);
  });

  it("declining leaves Vi ready and the unit exhausted", () => {
    const { game, legend, unit, ready } = stage(6);
    runCombat(game, [unit], 0, { yesNo: () => false });
    expect(game.state.cards[legend]!.exhausted ?? false).toBe(false);
    expect(game.state.cards[ready]!.exhausted).toBe(true);
  });

  it("does not trigger below 3 excess damage", () => {
    const { game, legend, unit, ready } = stage(3);
    let asked = false;
    runCombat(game, [unit], 0, {
      yesNo: () => {
        asked = true;
        return false;
      },
    });
    expect(asked).toBe(false);
    expect(game.state.cards[legend]!.exhausted ?? false).toBe(false);
    expect(game.state.cards[ready]!.exhausted).toBe(true);
  });
});
