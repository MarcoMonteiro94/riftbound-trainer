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

const blast = free("Blast of Power");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(blast, sergeant, poro);

describe("Blast of Power: [Action]. Kill a unit at a battlefield.", () => {
  it("is registered and keeps its printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blast of Power")).toBe(true);
    expect(blast.keywords).toEqual([{ id: "action" }]);
  });

  it("rejects the play when every unit is in a Base", () => {
    const game = makeGame(
      { p1: { hand: [blast.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    expect(rejectionOf(() => game.play(blast.id)).code).toBe("no_legal_targets");
  });

  it("offers only units at battlefields, friendly or enemy", () => {
    const game = makeGame(
      { p1: { hand: [blast.id], base: [sergeant.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mineAtField, mineInBase] = baseOf(game, "p1");
    const [theirs] = baseOf(game, "p2");
    toBattlefield(game, mineAtField!, 0);
    toBattlefield(game, theirs!, 1);
    game.play(blast.id);
    expect([...optionsOf(game)].sort()).toEqual([mineAtField!, theirs!].sort());
    expect(optionsOf(game)).not.toContain(mineInBase);
  });

  it("kills the chosen enemy unit at a battlefield and sends it to its owner's trash", () => {
    const game = makeGame({ p1: { hand: [blast.id] }, p2: { base: [sergeant.id] } }, defs, []);
    const enemy = baseOf(game, "p2")[0]!;
    toBattlefield(game, enemy);
    cast(game, blast.id, [[enemy]]);
    expect(game.state.cards[enemy]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
    ]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("is an [Action]: not playable in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [blast.id] }, p2: { base: [poro.id] } }, defs);
    toBattlefield(game, baseOf(game, "p2")[0]!);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(blast.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [blast.id] }, p2: { base: [sergeant.id] } }, defs);
      const enemy = baseOf(game, "p2")[0]!;
      toBattlefield(game, enemy);
      cast(game, blast.id);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
