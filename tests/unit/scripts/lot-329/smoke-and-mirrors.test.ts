import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  rejectionOf,
  type Game,
} from "./helpers";

const spell = free("Smoke and Mirrors");
const call = free("Shadow's Call");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(spell, call, poro, sergeant, gust);

function staged(tempTarget: "first" | "second" | null) {
  const game = makeGame(
    {
      p1: {
        hand: tempTarget === null ? [spell.id] : [call.id, spell.id],
        base: [poro.id, sergeant.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(4).fill(gust.id) },
    },
    defs,
  );
  const [first] = namedIn(game, "p1", "base", poro.id);
  const [second] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [first!]);
  placeAt(game, 1, "p1", [second!]);
  if (tempTarget !== null) {
    const target = tempTarget === "first" ? first! : second!;
    game.play(call.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [target];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
  }
  return { game, first: first!, second: second! };
}

function swap(game: Game, first: string, second: string) {
  game.play(spell.id);
  let picks = 0;
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") {
      throw new Error(`Unexpected decision ${decision.kind}`);
    }
    picks += 1;
    return picks === 1 ? [first] : [second];
  });
}

describe("Smoke and Mirrors: [Hidden]. [Action]. Choose a unit you control and another at a different location. If at least one has [Temporary], move each to the other's location. Draw 1.", () => {
  it("is registered with Hidden and the two choices, condition, moves and draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Smoke and Mirrors")).toBe(true);
    expect(CARD_SCRIPTS["Smoke and Mirrors"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Smoke and Mirrors"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "first",
        },
        {
          kind: "choose",
          filter: {
            type: "unit",
            controller: "friendly",
            not: { atLocationOf: { bound: "first" } },
          },
          count: { exact: 1 },
          bind: "second",
        },
        {
          kind: "if",
          condition: { kind: "any" },
          then: {
            kind: "sequence",
            steps: [
              {
                kind: "move",
                units: { bound: "first" },
                to: { locationOf: { bound: "second" } },
                bindFrom: "firstOrigin",
              },
              {
                kind: "move",
                units: { bound: "second" },
                to: { boundLocation: "firstOrigin" },
              },
            ],
          },
        },
        { kind: "draw", amount: 1 },
      ],
    });
  });

  it("swaps both units and draws 1 when one of them has Temporary", () => {
    const { game, first, second } = staged("first");
    const before = namedIn(game, "p1", "hand", gust.id).length;
    swap(game, first, second);
    expect(game.state.battlefields[0]!.units).toEqual([second]);
    expect(game.state.battlefields[1]!.units).toEqual([first]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(before + 1);
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]!.defId)).toContain(
      spell.id,
    );
  });

  it("swaps when only the second unit has Temporary", () => {
    const { game, first, second } = staged("second");
    swap(game, first, second);
    expect(game.state.battlefields[0]!.units).toEqual([second]);
    expect(game.state.battlefields[1]!.units).toEqual([first]);
  });

  it("only offers the second unit at a different location and draws 1 without moving when neither has Temporary", () => {
    const game = makeGame(
      {
        p1: {
          hand: [spell.id],
          base: [poro.id, sergeant.id, poro.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [first] = namedIn(game, "p1", "base", poro.id);
    const [second] = namedIn(game, "p1", "base", sergeant.id);
    const [sameAsSecond] = namedIn(game, "p1", "base", poro.id).filter((id) => id !== first);
    placeAt(game, 0, "p1", [first!]);
    placeAt(game, 1, "p1", [second!, sameAsSecond!]);
    const before = namedIn(game, "p1", "hand", gust.id).length;
    game.play(spell.id);
    let optionsSeen: readonly string[] = [];
    let picks = 0;
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      picks += 1;
      if (picks === 2) optionsSeen = decision.options as readonly string[];
      return picks === 1 ? [first!] : [second!];
    });
    expect([...optionsSeen].sort()).toEqual([second!, sameAsSecond!].sort());
    expect(optionsSeen).not.toContain(first);
    expect(game.state.battlefields[0]!.units).toEqual([first]);
    expect(game.state.battlefields[1]!.units).toEqual([second, sameAsSecond]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(before + 1);
  });

  it("cannot be played without two friendly units at different locations", () => {
    const one = makeGame({ p1: { hand: [spell.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => one.play(spell.id)).code).toBe("no_legal_targets");

    const same = makeGame({ p1: { hand: [spell.id], base: [poro.id, sergeant.id] } }, defs);
    expect(rejectionOf(() => same.play(spell.id)).code).toBe("no_legal_targets");

    const enemies = makeGame(
      { p1: { hand: [spell.id] }, p2: { base: [poro.id, sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => enemies.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("is an Action: cannot be played on the opponent's turn", () => {
    const { game } = staged(null);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(spell.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});
