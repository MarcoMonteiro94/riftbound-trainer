import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { def, defsOf, driveWith, free, makeGame } from "./helpers";

const spell = free("Arise!");
const equipment = def("Cull");
const defs = defsOf(spell, equipment);

const soldiers = (game: ReturnType<typeof makeGame>) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]?.defId === "token:Sand Soldier");

describe("Arise!: play a 2 Might Sand Soldier token per Equipment you control, then ready two of them", () => {
  it("plays a token per friendly Equipment and readies two of three", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [equipment.id, equipment.id, equipment.id] },
        p2: { base: [equipment.id] },
      },
      defs,
    );
    game.play(spell.id);
    let chosen: readonly CardInstanceId[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        chosen = options.slice(0, 2);
        return [...chosen];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const tokens = soldiers(game);
    expect(tokens).toHaveLength(3);
    expect(game.defs["token:Sand Soldier"]!.might).toBe(2);
    expect(chosen).toHaveLength(2);
    expect(tokens.filter((id) => game.state.cards[id]!.exhausted === false)).toHaveLength(2);
    expect(tokens.filter((id) => game.state.cards[id]!.exhausted === true)).toHaveLength(1);
  });

  it("plays the tokens and readies the chosen two in one chain item (388.1)", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [equipment.id, equipment.id, equipment.id] },
        p2: { base: [equipment.id] },
      },
      defs,
    );
    game.play(spell.id);
    // The whole effect resolves in the spell's own resolution: the choice is asked now,
    // not from an extra reflexive item (388.1: the text has no "Do this").
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly CardInstanceId[];
    expect(options).toHaveLength(3);
    game.decide(options.slice(0, 2));
    expect(game.state.chain.items).toHaveLength(0);
    const tokens = soldiers(game);
    expect(tokens).toHaveLength(3);
    expect(tokens.filter((id) => game.state.cards[id]!.exhausted === false)).toHaveLength(2);
  });

  it("readies both tokens with two Equipment, and plays none with zero", () => {
    const two = makeGame({ p1: { hand: [spell.id], base: [equipment.id, equipment.id] } }, defs);
    two.play(spell.id);
    driveWith(two, (decision) => {
      if (decision.kind === "chooseObjects") {
        return [...(decision.options as readonly CardInstanceId[])];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(soldiers(two)).toHaveLength(2);
    expect(soldiers(two).every((id) => two.state.cards[id]!.exhausted === false)).toBe(true);

    const one = makeGame({ p1: { hand: [spell.id], base: [equipment.id] } }, defs);
    one.play(spell.id);
    driveWith(one, (decision) => {
      if (decision.kind === "chooseObjects") {
        return [...(decision.options as readonly CardInstanceId[])];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(soldiers(one)).toHaveLength(1);
    expect(one.state.cards[soldiers(one)[0]!]!.exhausted).toBe(false);

    const none = makeGame({ p1: { hand: [spell.id] }, p2: { base: [equipment.id] } }, defs);
    none.play(spell.id);
    driveWith(none, () => {
      throw new Error("No decision expected");
    });
    expect(soldiers(none)).toHaveLength(0);
  });
});
