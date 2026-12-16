import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, def, defsOf, makeGame, namedIn, resolveAll, setPool } from "./helpers";

const guardian = def("Crescent Guardian");
const spell: CardDefinition = {
  id: "spell-test",
  name: "Spell Test",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const defs = defsOf(guardian, spell);

function stage(withSpell: boolean) {
  const game = makeGame(
    { p1: { hand: withSpell ? [spell.id, guardian.id] : [guardian.id] } },
    defs,
  );
  setPool(game, 4, { chaos: 1 });
  if (withSpell) {
    game.play(spell.id);
    resolveAll(game);
  }
  return game;
}

describe("Crescent Guardian: if you've played a spell this turn, you may pay [chaos] as an additional cost to enter ready.", () => {
  it("is registered with the conditional optional chaos additional cost and the enter-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Crescent Guardian")).toBe(true);
    expect(CARD_SCRIPTS["Crescent Guardian"]!.additionalCosts).toMatchObject([
      {
        id: "chaos",
        optional: true,
        condition: {
          kind: "playedThisTurn",
          whose: "you",
          type: "spell",
          compare: { op: "gte", value: 1 },
        },
        cost: { power: ["chaos"] },
      },
    ]);
    expect(CARD_SCRIPTS["Crescent Guardian"]!.abilities).toMatchObject([
      {
        id: "enterReadyIfPaid",
        kind: "replacement",
        event: "enterBoard",
        condition: { kind: "paidAdditional", id: "chaos" },
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
    ]);
  });

  it("does not offer the cost before a spell was played this turn and enters exhausted", () => {
    const game = stage(false);
    game.play(guardian.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", guardian.id);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });

  it("pays [chaos] to enter ready after a spell was played", () => {
    const game = stage(true);
    game.play(guardian.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", guardian.id);
    expect(game.state.cards[played!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("declining keeps the [chaos] and enters exhausted", () => {
    const game = stage(true);
    game.play(guardian.id);
    answer(game, false);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", guardian.id);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });

  it("does not offer the cost when the player cannot pay [chaos]", () => {
    const game = makeGame({ p1: { hand: [spell.id, guardian.id] } }, defs);
    setPool(game, 4);
    game.play(spell.id);
    resolveAll(game);
    game.play(guardian.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", guardian.id);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage(true);
      game.play(guardian.id);
      answer(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
