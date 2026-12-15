import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const bot = free("Bubble Bot");
const otherMech = free("Gem Jammer");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(bot, otherMech, sergeant);

describe("Bubble Bot: When you play me, ready another friendly Mech.", () => {
  it("is registered with the play trigger choosing another friendly Mech", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bubble Bot")).toBe(true);
    expect(CARD_SCRIPTS["Bubble Bot"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "friendly",
              tags: ["Mech"],
              not: { self: true },
            },
            count: { exact: 1 },
            bind: "mech",
          },
          { kind: "ready", target: { bound: "mech" } },
        ],
      },
    });
  });

  it("offers another friendly Mech only and readies the chosen one", () => {
    const game = makeGame(
      {
        p1: { hand: [bot.id], base: [otherMech.id, otherMech.id, sergeant.id] },
        p2: { base: [otherMech.id] },
      },
      defs,
    );
    const [mechA, mechB] = namedIn(game, "p1", "base", otherMech.id);
    const [nonMech] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyMech] = namedIn(game, "p2", "base", otherMech.id);
    game.edit((draft) => {
      for (const id of [mechA!, mechB!, nonMech!, enemyMech!]) draft.cards[id]!.exhausted = true;
    });
    game.play(bot.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([mechA!, mechB!].sort());
    expect(options).not.toContain(nonMech);
    expect(options).not.toContain(enemyMech);
    game.decide([mechA!]);
    resolveAll(game);
    expect(game.state.cards[mechA!]!.exhausted).toBe(false);
    expect(game.state.cards[mechB!]!.exhausted).toBe(true);
    expect(game.state.cards[enemyMech!]!.exhausted).toBe(true);
  });

  it("enters without readying anything when there is no other friendly Mech", () => {
    const game = makeGame(
      { p1: { hand: [bot.id], base: [sergeant.id] }, p2: { base: [otherMech.id] } },
      defs,
    );
    const [enemyMech] = namedIn(game, "p2", "base", otherMech.id);
    game.edit((draft) => {
      draft.cards[enemyMech!]!.exhausted = true;
    });
    game.play(bot.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", bot.id)).toHaveLength(1);
    expect(game.state.cards[enemyMech!]!.exhausted).toBe(true);
  });
});
