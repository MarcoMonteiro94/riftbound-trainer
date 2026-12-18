import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  cast,
  defsOf,
  free,
  makeGame,
  opponentsTurn,
  optionsOf,
  rejectionOf,
  toBattlefield,
} from "./helpers";

const ray = free("Hextech Ray");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(ray, sergeant, poro);

describe("Hextech Ray: [Action]. Deal 3 to a unit at a battlefield.", () => {
  it("is registered and keeps its printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hextech Ray")).toBe(true);
    expect(ray.keywords).toEqual([{ id: "action" }]);
  });

  it("rejects the play when every unit is in a Base", () => {
    const game = makeGame({ p1: { hand: [ray.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(ray.id)).code).toBe("no_legal_targets");
  });

  it("offers only units at battlefields, friendly or enemy", () => {
    const game = makeGame(
      {
        p1: { hand: [ray.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [mineAtField, mineInBase] = baseOf(game, "p1");
    const [enemyAtField, enemyInBase] = baseOf(game, "p2");
    toBattlefield(game, mineAtField!, 1);
    toBattlefield(game, enemyAtField!, 0);
    game.play(ray.id);
    expect([...optionsOf(game)].sort()).toEqual([mineAtField!, enemyAtField!].sort());
    expect(optionsOf(game)).not.toContain(enemyInBase);
    expect(optionsOf(game)).not.toContain(mineInBase);
  });

  it("deals no damage while it sits on the chain, only when it resolves (#759)", () => {
    const game = makeGame({ p1: { hand: [ray.id] }, p2: { base: [sergeant.id] } }, defs);
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    game.play(ray.id);
    expect(game.state.cards[target]).toMatchObject({ damage: 0 });
    game.passBoth();
    expect(game.state.cards[target]).toMatchObject({ damage: 3 });
  });

  it("deals 3 to a unit at a battlefield: survives at 4 Might, dies at 2", () => {
    const survive = makeGame({ p1: { hand: [ray.id] }, p2: { base: [sergeant.id] } }, defs);
    const target = baseOf(survive, "p2")[0]!;
    toBattlefield(survive, target);
    cast(survive, ray.id);
    expect(survive.state.cards[target]).toMatchObject({ damage: 3 });

    const die = makeGame({ p1: { hand: [ray.id] }, p2: { base: [poro.id] } }, defs);
    const weak = baseOf(die, "p2")[0]!;
    toBattlefield(die, weak);
    cast(die, ray.id);
    expect(die.state.cards[weak]).toBeUndefined();
    expect(die.state.players.p2.trash.map((id) => die.state.cards[id]!.defId)).toEqual([poro.id]);
  });

  it("is an [Action]: not playable in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [ray.id] }, p2: { base: [sergeant.id] } }, defs);
    toBattlefield(game, baseOf(game, "p2")[0]!);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(ray.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [ray.id] }, p2: { base: [sergeant.id] } }, defs);
      const target = baseOf(game, "p2")[0]!;
      toBattlefield(game, target);
      cast(game, ray.id);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
