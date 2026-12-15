import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const renekton = free("Renekton - Rage Fueled");
const sergeant = free("Vanguard Sergeant");
const rune = free("Fury Rune");
const defs = defsOf(renekton, sergeant, rune);

function attackWith(runes: number): { game: Game; here: CardInstanceId[]; away: CardInstanceId } {
  const game = makeGame(
    {
      p1: { base: [renekton.id], runes: Array<string>(runes).fill(rune.id) },
      p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", renekton.id);
  const [enemyA, enemyB, enemyC] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [enemyA!, enemyB!]);
  placeAt(game, 1, "p2", [enemyC!]);
  attack(game, [attacker!]);
  settle(game);
  resolveAll(game);
  return { game, here: [enemyA!, enemyB!], away: enemyC! };
}

describe("Renekton - Rage Fueled: [Accelerate]. When I attack, if you control 4 or fewer runes, deal 2 to all enemy units here.", () => {
  it("is registered with Accelerate and the conditional attack deal", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Renekton - Rage Fueled")).toBe(true);
    expect(CARD_SCRIPTS["Renekton - Rage Fueled"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Renekton - Rage Fueled"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "if",
        then: {
          kind: "deal",
          target: { type: "unit", controller: "enemy", location: "here" },
          amount: 2,
        },
      },
    });
  });

  it("deals 2 to every enemy unit here with 4 or fewer runes, and none with 5", () => {
    const few = attackWith(4);
    for (const id of few.here) expect(few.game.state.cards[id]!.damage).toBe(2);
    expect(few.game.state.cards[few.away]!.damage).toBe(0);

    const many = attackWith(5);
    for (const id of many.here) expect(many.game.state.cards[id]!.damage).toBe(0);
    expect(many.game.state.cards[many.away]!.damage).toBe(0);
  });

  it("has Accelerate: pays [1][fury] to enter ready or enters exhausted", () => {
    const pay = (accepted: boolean) => {
      const game = makeGame(
        { p1: { hand: [renekton.id], runes: Array<string>(2).fill(rune.id) } },
        defs,
      );
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.fury = 1;
      });
      game.play(renekton.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, accepted);
      resolveAll(game);
      return namedIn(game, "p1", "base", renekton.id).map((id) => game.state.cards[id]!.exhausted);
    };
    expect(pay(false)).toEqual([true]);
    expect(pay(true)).toEqual([false]);
  });
});
