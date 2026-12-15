import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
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

const cleave = free("Cleave");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(cleave, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Cleave: [Action]. Give a unit [Assault 3] this turn.", () => {
  it("is registered and keeps its printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Cleave")).toBe(true);
    expect(cleave.keywords).toEqual([{ id: "action" }]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [cleave.id] } }, defs);
    expect(rejectionOf(() => game.play(cleave.id)).code).toBe("no_legal_targets");
  });

  it("offers every unit, friendly or enemy", () => {
    const game = makeGame(
      { p1: { hand: [cleave.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const mine = baseOf(game, "p1")[0]!;
    const theirs = baseOf(game, "p2")[0]!;
    game.play(cleave.id);
    expect([...optionsOf(game)].sort()).toEqual([mine, theirs].sort());
  });

  it("gives Assault 3 this turn: the unit has +3 Might while attacking", () => {
    const game = makeGame(
      { p1: { hand: [cleave.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const unit = baseOf(game, "p1")[0]!;
    const defender = baseOf(game, "p2")[0]!;
    cast(game, cleave.id, [[unit]]);
    expect(keywordsOf(game.state, game.defs, unit, providers)).toEqual([
      { id: "assault", value: 3 },
    ]);
    toBattlefield(game, defender, 0);
    attack(game, [unit]);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(7);
  });

  it("ends at the end of the turn", () => {
    const game = makeGame({ p1: { hand: [cleave.id], base: [sergeant.id] } }, defs);
    const unit = baseOf(game, "p1")[0]!;
    cast(game, cleave.id, [[unit]]);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(keywordsOf(game.state, game.defs, unit, providers)).toEqual([]);
  });

  it("is an [Action]: not playable in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [cleave.id] }, p2: { base: [sergeant.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(cleave.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [cleave.id], base: [sergeant.id] } }, defs);
      cast(game, cleave.id);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
