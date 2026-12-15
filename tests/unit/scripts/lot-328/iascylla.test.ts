import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const iascylla = free("Iascylla");
const poro = free("Daring Poro");
const gust = free("Gust");
const field = free("Vanguard Sergeant");
const defs = defsOf(iascylla, poro, gust, field);

function hold(accept: boolean) {
  const game = makeGame(
    {
      p1: {
        base: [iascylla.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        base: [poro.id, poro.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
  const [self] = namedIn(game, "p1", "base", iascylla.id);
  const [enemyBase, enemyField] = namedIn(game, "p2", "base", poro.id);
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  placeAt(game, 0, "p1", [self!]);
  placeAt(game, 1, "p2", [enemyField!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  let options: readonly string[] | undefined;
  let asked = false;
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") {
        asked = true;
        game.decide(accept);
      } else if (decision.kind === "chooseObjects") {
        options = decision.options as readonly string[];
        game.decide([enemyBase!]);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  return { game, self: self!, enemyBase: enemyBase!, enemyField: enemyField!, options, asked };
}

describe("Iascylla: When I hold, at the start of your next Main Phase, you may move an enemy unit to this battlefield.", () => {
  it("is registered with the hold delayed trigger and optional move", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Iascylla")).toBe(true);
    expect(CARD_SCRIPTS["Iascylla"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            kind: "triggered",
            trigger: { event: "phaseStarted", phase: "main", player: "you" },
            effect: {
              kind: "may",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "unit", controller: "enemy", not: { location: "here" } },
                    count: { exact: 1 },
                    bind: "enemy",
                  },
                  { kind: "move", units: { bound: "enemy" }, to: "here" },
                ],
              },
            },
          },
        },
      },
    });
  });

  it("offers enemy units not already there at the start of your next Main Phase and moves the chosen one", () => {
    const { game, self, enemyBase, enemyField, options, asked } = hold(true);
    expect(asked).toBe(true);
    expect([...options!].sort()).toEqual([enemyBase, enemyField].sort());
    expect(options).not.toContain(self);
    expect(game.state.battlefields[0]!.units).toContain(enemyBase);
    expect(game.state.battlefields[0]!.units).toContain(self);
    expect(game.state.battlefields[1]!.units).toEqual([enemyField]);
    expect(game.state.cards[enemyBase]!.controller).toBe("p2");
  });

  it("declining leaves the enemy unit where it was", () => {
    const { game, enemyBase, enemyField, asked } = hold(false);
    expect(asked).toBe(true);
    expect(game.state.players.p2.base).toEqual([enemyBase]);
    expect(game.state.battlefields[0]!.units).not.toContain(enemyBase);
    expect(game.state.battlefields[1]!.units).toEqual([enemyField]);
  });
});
