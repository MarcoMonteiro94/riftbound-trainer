import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "../lot-317/helpers";

const spell = free("Downwell");
const unit = free("Vanguard Sergeant");
const gear = free("Cull");
const defs = defsOf(spell, unit, gear);

function stage(): Game {
  return makeGame(
    {
      p1: { hand: [spell.id], base: [unit.id, gear.id] },
      p2: { base: [unit.id, gear.id] },
    },
    defs,
  );
}

describe("Downwell: Return all units and gear to their owners' hands.", () => {
  it("is registered with its return-all effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Downwell")).toBe(true);
    expect(CARD_SCRIPTS["Downwell"]!.effect).toEqual({
      kind: "returnToHand",
      target: { type: ["unit", "gear"] },
    });
  });

  it("returns every unit and gear on the board from both players to their owners' hands", () => {
    const game = stage();
    game.play(spell.id);
    resolveAll(game);
    expect(
      game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId !== spell.id),
    ).toEqual([]);
    expect(game.state.players.p2.base).toEqual([]);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", gear.id)).toHaveLength(1);
  });

  it("returns an attached Equipment together with its unit", () => {
    const axe = free("Spinning Axe");
    const localDefs = defsOf(spell, unit, axe);
    const game = makeGame({ p1: { hand: [axe.id, spell.id], base: [unit.id] } }, localDefs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.play(axe.id);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    const [attached] = namedIn(game, "p1", "base", axe.id);
    expect(game.state.cards[attached!]!.attachedTo).toBe(target);
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", axe.id)).toHaveLength(1);
    expect(game.state.players.p1.base).toEqual([]);
  });

  it("does nothing to empty boards and still resolves to the trash", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = stage();
      game.play(spell.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
