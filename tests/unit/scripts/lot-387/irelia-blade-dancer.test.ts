import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conquerWith, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const irelia = free("Irelia - Blade Dancer");
const sergeant = free("Vanguard Sergeant");
const targetSpell = {
  id: "targetFriendly",
  name: "targetFriendly",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: { type: "unit" as const },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "giveMight" as const,
        target: { bound: "unit" },
        amount: 1,
        duration: "thisTurn" as const,
      },
    ],
  },
};
const defs = defsOf(irelia, sergeant, targetSpell);

function chooseFriendly(game: Game, target: string, yes: boolean) {
  game.play(targetSpell.id);
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([target]);
      else if (decision.kind === "yesNo") game.decide(yes);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("Irelia - Blade Dancer", () => {
  it("is registered with both triggered abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Irelia - Blade Dancer")).toBe(true);
    expect(CARD_SCRIPTS["Irelia - Blade Dancer"]!.abilities).toHaveLength(2);
  });

  it("may exhaust and pay [rainbow] to ready the friendly unit chosen by a targeted spell", () => {
    const game = makeGame(
      { p1: { legend: irelia.id, base: [sergeant.id], hand: [targetSpell.id] } },
      defs,
    );
    const [ireliaId] = namedIn(game, "p1", "legendZone", irelia.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
      draft.runePools.p1.universal = 1;
    });
    chooseFriendly(game, unit!, true);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(game.state.cards[ireliaId!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("does not trigger on an enemy unit, and can decline the optional effect", () => {
    const game = makeGame(
      { p1: { legend: irelia.id, base: [sergeant.id], hand: [targetSpell.id] } },
      defs,
    );
    const [ireliaId] = namedIn(game, "p1", "legendZone", irelia.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
      draft.runePools.p1.universal = 1;
    });
    chooseFriendly(game, unit!, false);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.cards[ireliaId!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.universal).toBe(1);

    const enemyGame = makeGame(
      {
        p1: { legend: irelia.id, base: [sergeant.id], hand: [targetSpell.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(enemyGame, "p2", "base", sergeant.id);
    enemyGame.edit((draft) => {
      draft.cards[enemy!]!.exhausted = true;
      draft.runePools.p1.universal = 1;
    });
    enemyGame.play(targetSpell.id);
    enemyGame.decide([enemy!]);
    resolveAll(enemyGame);
    expect(enemyGame.state.pendingDecision).toBeNull();
    expect(enemyGame.state.cards[enemy!]!.exhausted).toBe(true);
  });

  it("may pay [1] to ready herself when she conquers; declining leaves her exhausted", () => {
    const conquer = (yes: boolean) => {
      const game = makeGame({ p1: { legend: irelia.id, base: [sergeant.id] } }, defs);
      const [ireliaId] = namedIn(game, "p1", "legendZone", irelia.id);
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      game.edit((draft) => {
        draft.cards[ireliaId!]!.exhausted = true;
        draft.runePools.p1.energy = 1;
      });
      conquerWith(game, [unit!]);
      for (let guard = 0; guard < 40; guard++) {
        const decision = game.state.pendingDecision;
        if (decision !== null) {
          if (decision.kind === "yesNo") game.decide(yes);
          else throw new Error(`Unexpected decision ${decision.kind}`);
          continue;
        }
        if (game.state.chain.items.length > 0) {
          game.passBoth();
          continue;
        }
        break;
      }
      return { game, ireliaId: ireliaId! };
    };
    const accepted = conquer(true);
    expect(accepted.game.state.cards[accepted.ireliaId]!.exhausted).toBe(false);
    expect(accepted.game.state.runePools.p1.energy).toBe(0);
    const declined = conquer(false);
    expect(declined.game.state.cards[declined.ireliaId]!.exhausted).toBe(true);
    expect(declined.game.state.runePools.p1.energy).toBe(1);
  });
});
