import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const wind = free("Wind and Ghosts");
const poro = free("Daring Poro"); // Might 2
const sergeant = free("Vanguard Sergeant"); // Might 4
const defs = defsOf(wind, poro, sergeant);

describe("Wind and Ghosts: [Action]. Choose a unit at a battlefield. If it has 3 Might or less, banish it. Otherwise, return it to its owner's hand.", () => {
  it("is registered with the conditional banish or return", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Wind and Ghosts")).toBe(true);
    expect(CARD_SCRIPTS["Wind and Ghosts"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield" },
          count: { exact: 1 },
          bind: "unit",
        },
        {
          kind: "if",
          condition: {
            kind: "count",
            filter: { in: { bound: "unit" }, might: { op: "lte", value: 3 } },
            compare: { op: "gte", value: 1 },
          },
          then: { kind: "banish", target: { bound: "unit" } },
          else: { kind: "returnToHand", target: { bound: "unit" } },
        },
      ],
    });
  });

  it("banishes a chosen unit with 3 Might or less", () => {
    const game = makeGame({ p1: { hand: [wind.id] }, p2: { base: [poro.id] } }, defs);
    const [small] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [small!]);
    game.play(wind.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "banishment", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(0);
  });

  it("returns a chosen unit with more than 3 Might to its owner's hand", () => {
    const game = makeGame({ p1: { hand: [wind.id] }, p2: { base: [sergeant.id] } }, defs);
    const [big] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [big!]);
    game.play(wind.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "banishment", sergeant.id)).toHaveLength(0);
  });

  it("only offers units at battlefields and rejects being played without one", () => {
    const game = makeGame({ p1: { hand: [wind.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(wind.id)).code).toBe("no_legal_targets");
    const staged = makeGame(
      { p1: { hand: [wind.id] }, p2: { base: [poro.id, sergeant.id, poro.id] } },
      defs,
    );
    const [onBoard] = namedIn(staged, "p2", "base", poro.id);
    const [inBase] = namedIn(staged, "p2", "base", sergeant.id);
    const [, secondOnBoard] = namedIn(staged, "p2", "base", poro.id);
    placeAt(staged, 0, "p2", [onBoard!, secondOnBoard!]);
    staged.play(wind.id);
    expect([...optionsOf(staged)].sort()).toEqual([onBoard!, secondOnBoard!].sort());
    expect(optionsOf(staged)).not.toContain(inBase);
  });
});
