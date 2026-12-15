import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, settle, type Game } from "./helpers";

const charm = free("Charm");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(charm, sergeant);

function locationOptions(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseLocation" });
  return decision.options as readonly string[];
}

/** Plays Charm, chooses `target` and then `destination`. */
function moveEnemy(game: Game, target: string, destination: string) {
  game.play(charm.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  settle(game);
  expect(locationOptions(game)).toContain(destination);
  game.decide(destination);
  settle(game);
}

describe("Charm: Move an enemy unit.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Charm")).toBe(true);
  });

  it("moves the chosen enemy unit to a chosen battlefield", () => {
    const game = makeGame(
      { p1: { hand: [charm.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [target, other] = namedIn(game, "p2", "base", sergeant.id);
    const field1 = game.state.battlefields[1]!.card;
    moveEnemy(game, target!, field1);
    expect(game.state.battlefields[1]!.units).toEqual([target]);
    expect(game.state.cards[target!]!.controller).toBe("p2");
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([other]);
  });

  it("offers its controller's Base and only the other battlefields", () => {
    const game = makeGame({ p1: { hand: [charm.id] }, p2: { base: [sergeant.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", sergeant.id);
    const [field0, field1] = game.state.battlefields.map((bf) => bf.card);
    // From the Base: the Base is not a destination (447), both battlefields are.
    moveEnemy(game, target!, field0!);
    expect(game.state.battlefields[0]!.units).toEqual([target]);

    // From a battlefield: the Base and the other battlefield are offered.
    const second = makeGame({ p1: { hand: [charm.id] }, p2: { base: [sergeant.id] } }, defs);
    const [unit] = namedIn(second, "p2", "base", sergeant.id);
    second.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(unit!);
      draft.battlefields[0]!.controller = "p2";
    });
    second.play(charm.id);
    settle(second);
    expect([...locationOptions(second)].sort()).toEqual(["base", field1!].sort());
  });

  it("moves the enemy unit to its controller's Base", () => {
    const game = makeGame({ p1: { hand: [charm.id] }, p2: { base: [sergeant.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(target!);
      draft.battlefields[0]!.controller = "p2";
    });
    moveEnemy(game, target!, "base");
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([target]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("cannot be played without an enemy unit", () => {
    const game = makeGame({ p1: { hand: [charm.id] } }, defs);
    expect(rejectionOf(() => game.play(charm.id)).code).toBe("no_legal_targets");
  });

  it("does not target a friendly unit", () => {
    const game = makeGame({ p1: { hand: [charm.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(charm.id)).code).toBe("no_legal_targets");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [charm.id] }, p2: { base: [sergeant.id] } }, defs);
      const [target] = namedIn(game, "p2", "base", sergeant.id);
      moveEnemy(game, target!, game.state.battlefields[0]!.card);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
