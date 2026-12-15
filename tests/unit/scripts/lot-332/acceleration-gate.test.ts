import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, type Game } from "./helpers";

const gate = free("Acceleration Gate");
const sergeant = free("Vanguard Sergeant");
const hammer = free("Hand Hammer");
const legend = free("Shen - Eye of Twilight");
const calmRune = free("Calm Rune");
const defs = defsOf(gate, sergeant, hammer, legend, calmRune);

function staged() {
  const game = makeGame(
    {
      p1: {
        hand: [gate.id],
        base: [sergeant.id, hammer.id],
        exhaustedRunes: [calmRune.id],
        legend: legend.id,
      },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  const [gear] = namedIn(game, "p1", "base", hammer.id);
  const [rune] = namedIn(game, "p1", "base", calmRune.id);
  const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
  game.edit((draft) => {
    draft.cards[unit!]!.exhausted = true;
    draft.cards[gear!]!.exhausted = true;
  });
  return { game, unit: unit!, gear: gear!, rune: rune!, legendId: legendId! };
}

function playGate(game: Game, pick: readonly string[]) {
  game.play(gate.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  const options = optionsOf(game);
  game.decide([...pick]);
  resolveAll(game);
  return options;
}

describe("Acceleration Gate: Ready up to 4 units, gear, and/or runes.", () => {
  it("is registered with the up-to-4 choice over units, gear and runes", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Acceleration Gate")).toBe(true);
    expect(CARD_SCRIPTS["Acceleration Gate"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: ["unit", "gear", "rune"] },
          count: { upTo: 4 },
        },
        { kind: "ready" },
      ],
    });
  });

  it("readies up to four chosen objects and does not offer legends or battlefields", () => {
    const { game, unit, gear, rune, legendId } = staged();
    const options = playGate(game, [unit, gear, rune]);
    expect([...options].sort()).toEqual([unit, gear, rune].sort());
    expect(options).not.toContain(legendId);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(game.state.cards[gear]!.exhausted).toBe(false);
    expect(game.state.cards[rune]!.exhausted).toBe(false);
  });

  it("lets the player choose fewer than four targets", () => {
    const { game, unit, gear, rune } = staged();
    playGate(game, [unit]);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
    expect(game.state.cards[rune]!.exhausted).toBe(true);
  });
});
