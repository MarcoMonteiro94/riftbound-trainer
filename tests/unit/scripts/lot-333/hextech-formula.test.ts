import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const formula = free("Hextech Formula");
const focus = free("Seal of Focus");
const machete = free("Hunter's Machete");
const defs = defsOf(formula, focus, machete);

describe("Hextech Formula: This enters exhausted. [Exhaust]: Empower another gear.", () => {
  it("is registered with the enter-exhausted replacement and the Empower-gear ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hextech Formula")).toBe(true);
    expect(CARD_SCRIPTS["Hextech Formula"]!.abilities).toMatchObject([
      {
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: true }],
      },
      {
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "gear", self: false }, bind: "gear" },
            { kind: "empower", target: { bound: "gear" } },
          ],
        },
      },
    ]);
  });

  it("enters exhausted when played", () => {
    const game = makeGame({ p1: { hand: [formula.id] } }, defs);
    game.play(formula.id);
    resolveAll(game);
    const [entered] = namedIn(game, "p1", "base", formula.id);
    expect(game.state.cards[entered!]!.exhausted).toBe(true);
  });

  it("exhausts itself to Empower another gear, never offering itself", () => {
    const game = makeGame(
      { p1: { base: [formula.id, focus.id] }, p2: { base: [machete.id] } },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", formula.id);
    const [ally] = namedIn(game, "p1", "base", focus.id);
    const [enemy] = namedIn(game, "p2", "base", machete.id);
    let offered: readonly string[] = [];
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: self!,
      abilityId: "empowerAnotherGear",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = decision.options as readonly string[];
        return [ally!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect([...offered].sort()).toEqual([ally!, enemy].sort());
    expect(offered).not.toContain(self);
    expect(game.state.cards[self!]!.exhausted).toBe(true);
    expect(game.state.cards[ally!]!.empowered).toBe(true);
    expect(game.state.cards[enemy!]!.empowered).toBeFalsy();
    // Exhausted, it cannot be activated again.
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: self!,
          abilityId: "empowerAnotherGear",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("rejects the activation when there is no other gear", () => {
    const game = makeGame({ p1: { base: [formula.id] } }, defs);
    const [self] = namedIn(game, "p1", "base", formula.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: self!,
          abilityId: "empowerAnotherGear",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
