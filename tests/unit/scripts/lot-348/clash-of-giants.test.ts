import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const clash = free("Clash of Giants");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const dummy: CardDefinition = {
  id: "ogre-dummy",
  name: "Ogre Dummy",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const defs = defsOf(clash, sergeant, poro, dummy);

function pickIn(game: Game, want: string) {
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
    const options = decision.options as readonly string[];
    expect(options).toContain(want);
    return [want];
  });
}

describe("Clash of Giants: Choose two units. They deal damage equal to their Mights to each other.", () => {
  it("is registered with two distinct unit choices and both damage directions", () => {
    expect(CARD_SCRIPTS["Clash of Giants"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "first" },
        { kind: "choose", filter: { not: { in: { bound: "first" } } }, bind: "second" },
        { kind: "deal", target: { bound: "second" }, amount: { mightOf: { bound: "first" } } },
        { kind: "deal", target: { bound: "first" }, amount: { mightOf: { bound: "second" } } },
      ],
    });
  });

  it("makes the two chosen units deal their Mights to each other", () => {
    const game = makeGame(
      { p1: { hand: [clash.id], base: [sergeant.id] }, p2: { base: [dummy.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [foe] = namedIn(game, "p2", "base", dummy.id);
    game.play(clash.id);
    pickIn(game, mine!);
    resolveAll(game);
    expect(game.state.cards[foe!]!.damage).toBe(4);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
  });

  it("can choose two friendly units and excludes the first from the second choice", () => {
    const game = makeGame(
      { p1: { hand: [clash.id], base: [sergeant.id, poro.id, poro.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const little = namedIn(game, "p1", "base", poro.id);
    game.play(clash.id);
    const first = optionsOf(game);
    game.decide([mine!]);
    const second = optionsOf(game);
    expect(second).not.toContain(mine!);
    expect([...second].sort()).toEqual([...little].sort());
    game.decide([little[0]!]);
    resolveAll(game);
    expect(game.state.cards[mine!]!.damage).toBe(2);
    expect(game.state.cards[little[0]!]).toBeUndefined();
    expect(game.state.cards[little[1]!]).toBeDefined();
    expect(first).toHaveLength(3);
  });

  it("rejects with fewer than two units on the board", () => {
    const game = makeGame({ p1: { hand: [clash.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(clash.id)).code).toBe("no_legal_targets");
  });
});
