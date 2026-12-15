import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle } from "./helpers";

const marai = free("Mischievous Marai");
const unit = free("Vanguard Sergeant");
const defs = defsOf(marai, unit);

describe("Mischievous Marai: [Hidden]. When you play me to a battlefield, deal 2 to an enemy unit here.", () => {
  it("is registered with Hidden and the play-to-battlefield trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mischievous Marai")).toBe(true);
    expect(CARD_SCRIPTS["Mischievous Marai"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Mischievous Marai"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        playedTo: "battlefield",
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", controller: "enemy", location: "here" } },
          { kind: "deal", amount: 2 },
        ],
      },
    });
  });

  it("deals 2 to a chosen enemy unit at that battlefield and not to one elsewhere", () => {
    const game = makeGame(
      {
        p1: { hand: [marai.id], base: [unit.id] },
        p2: { base: [unit.id, unit.id, unit.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", unit.id);
    const [here, hereToo, away] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p2", [here!]);
    placeAt(game, 0, "p2", [hereToo!]);
    placeAt(game, 0, "p1", [ally!]);
    game.play(marai.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [here!, hereToo!].sort(),
    );
    game.decide([here!]);
    resolveAll(game);
    expect(game.state.cards[here!]!.damage).toBe(2);
    expect(game.state.cards[hereToo!]!.damage).toBe(0);
    expect(game.state.cards[away!]!.damage).toBe(0);
  });

  it("plays without dealing when there is no enemy unit at the battlefield, and does not trigger when played to base", () => {
    const noEnemy = makeGame({ p1: { hand: [marai.id], base: [unit.id] } }, defs);
    const [ally] = namedIn(noEnemy, "p1", "base", unit.id);
    placeAt(noEnemy, 0, "p1", [ally!]);
    noEnemy.play(marai.id, {
      location: { kind: "battlefield", id: noEnemy.state.battlefields[0]!.card },
    });
    resolveAll(noEnemy);
    expect(noEnemy.state.pendingDecision).toBeNull();

    const atBase = makeGame({ p1: { hand: [marai.id] }, p2: { base: [unit.id] } }, defs);
    const [enemy] = namedIn(atBase, "p2", "base", unit.id);
    placeAt(atBase, 0, "p2", [enemy!]);
    atBase.play(marai.id);
    resolveAll(atBase);
    expect(atBase.state.cards[enemy!]!.damage).toBe(0);
  });
});
