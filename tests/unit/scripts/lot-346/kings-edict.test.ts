import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, settle } from "./helpers";

const edict = free("King's Edict");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const defs = defsOf(edict, unit, gear);

describe("King's Edict: Starting with the next player, each other player chooses a unit you don't control. Kill those units.", () => {
  it("is registered with an opponent resolution choice of units they control and a kill", () => {
    expect(CARD_SCRIPTS["King's Edict"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          when: "resolution",
          chooser: "opponent",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
        },
        { kind: "kill" },
      ],
    });
  });

  it("the opponent chooses one of their units and it dies; the caster's units and gear are not options", () => {
    const game = makeGame(
      {
        p1: { hand: [edict.id], base: [unit.id, gear.id] },
        p2: { base: [unit.id, unit.id] },
      },
      defs,
    );
    const p1Unit = namedIn(game, "p1", "base", unit.id)[0]!;
    const p2Units = namedIn(game, "p2", "base", unit.id);
    game.play(edict.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Units].sort());
    expect(optionsOf(game)).not.toContain(p1Unit);
    const p1View = projectState(game.state, "p1");
    expect(p1View.pendingDecision?.options).toEqual([null, null]);
    game.decide([p2Units[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([p1Unit]);
    expect(namedIn(game, "p2", "base", unit.id)).toEqual([p2Units[1]!]);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
    const hidden = projectState(game.state, "p1");
    for (const id of hidden.players.p2.hand) {
      expect(hidden.cards[id]?.defId).toBe(HIDDEN_DEF_ID);
    }
  });

  it("skips the choice when the opponent controls no unit", () => {
    const game = makeGame(
      { p1: { hand: [edict.id], base: [unit.id] }, p2: { base: [gear.id] } },
      defs,
    );
    const p1Unit = namedIn(game, "p1", "base", unit.id)[0]!;
    game.play(edict.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([p1Unit]);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(0);
  });

  it("when the opponent casts it, the caster chooses a unit the opponent controls", () => {
    const game = makeGame(
      {
        p1: { base: [unit.id, unit.id] },
        p2: { hand: [edict.id], base: [unit.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    const p1Units = namedIn(game, "p1", "base", unit.id);
    game.play(edict.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...p1Units].sort());
    game.decide([p1Units[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([p1Units[1]!]);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
  });
});
