import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const reveler = free("Twilight Reveler");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(reveler, sergeant, poro);

describe("Twilight Reveler: When I attack, ready another friendly unit.", () => {
  it("is registered with the attack trigger and ready effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Twilight Reveler")).toBe(true);
    expect(CARD_SCRIPTS["Twilight Reveler"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    });
  });

  it("readies a chosen other friendly unit and not an enemy unit", () => {
    const game = makeGame(
      {
        p1: { base: [reveler.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", reveler.id);
    const allies = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [enemyOther] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.edit((draft) => {
      draft.cards[allies[0]!]!.exhausted = true;
      draft.cards[allies[1]!]!.exhausted = true;
    });
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...allies].sort());
    game.decide([allies[1]!]);
    resolveAll(game);
    expect(game.state.cards[allies[0]!]!.exhausted).toBe(true);
    expect(game.state.cards[allies[1]!]!.exhausted).toBe(false);
    expect(game.state.cards[enemyOther!]!.exhausted).toBe(false);
  });

  it("does nothing when there is no other friendly unit to ready", () => {
    const game = makeGame({ p1: { base: [reveler.id] }, p2: { base: [sergeant.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", reveler.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p1", "base", reveler.id)).toHaveLength(0);
  });
});
