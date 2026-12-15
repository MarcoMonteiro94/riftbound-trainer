import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const strike = free("Crescent Strike");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(strike, poro, sergeant);

describe("Crescent Strike: [Action]. Choose a battlefield and an enemy unit there. Deal 4 to that unit and 1 to each other enemy unit there.", () => {
  it("is registered with the battlefield and unit choices and the two Deals", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Crescent Strike")).toBe(true);
    expect(CARD_SCRIPTS["Crescent Strike"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "deal", target: { bound: "target" }, amount: 4 },
        {
          kind: "deal",
          target: {
            type: "unit",
            controller: "enemy",
            at: { bound: "field" },
            not: { in: { bound: "target" } },
          },
          amount: 1,
        },
      ],
    });
  });

  it("deals 4 to the chosen enemy unit and 1 to each other enemy unit there only", () => {
    const game = makeGame(
      {
        p1: { hand: [strike.id], base: [sergeant.id] },
        p2: { base: [poro.id, sergeant.id, poro.id, poro.id] },
      },
      defs,
    );
    const [chosen] = namedIn(game, "p2", "base", poro.id);
    const [other] = namedIn(game, "p2", "base", sergeant.id);
    const [otherPoro] = namedIn(game, "p2", "base", poro.id).filter((id) => id !== chosen);
    const [away] = namedIn(game, "p2", "base", poro.id).filter(
      (id) => id !== chosen && id !== otherPoro,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p2", [chosen!, other!, otherPoro!]);
    placeAt(game, 0, "p1", [friendly!]);
    placeAt(game, 1, "p2", [away!]);
    const field0 = game.state.battlefields[0]!.card;
    game.play(strike.id);
    let choice = 0;
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      choice += 1;
      if (choice === 1) {
        expect(decision.options).toContain(field0);
        return [field0];
      }
      expect([...(decision.options as readonly string[])].sort()).toEqual(
        [chosen!, other!, otherPoro!].sort(),
      );
      return [chosen!];
    });
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[other!]!.damage).toBe(1);
    expect(game.state.cards[otherPoro!]!.damage).toBe(1);
    expect(game.state.cards[away!]!.damage).toBe(0);
    expect(game.state.cards[friendly!]!.damage).toBe(0);
  });

  it("cannot be played without an enemy unit at a battlefield", () => {
    const noEnemy = makeGame({ p1: { hand: [strike.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(strike.id)).code).toBe("no_legal_targets");

    const baseEnemy = makeGame({ p1: { hand: [strike.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => baseEnemy.play(strike.id)).code).toBe("no_legal_targets");
  });
});
