import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { def, defsOf, driveWith, free, makeGame } from "./helpers";

const spell = free("Arise!");
const equipment = def("Cull");
const defs = defsOf(spell, equipment);

const soldiers = (game: ReturnType<typeof makeGame>) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]?.defId === "token:Sand Soldier");

describe("Arise!: Play a 2 Might Sand Soldier token for each Equipment you control. Then do this: Ready up to two of them. (errata oficial)", () => {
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

  it("puts the ready on its own Reflexive Trigger: a response window after the tokens (388.1)", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [equipment.id] } }, defs);
    game.play(spell.id);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    // The spell resolved and played the token exhausted; the Reflexive Trigger waits on the Chain.
    expect(game.state.pendingDecision).toBeNull();
    const tokens = soldiers(game);
    expect(tokens).toHaveLength(1);
    expect(game.state.cards[tokens[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(game.state.chain.items.some((item) => item.kind === "ability")).toBe(true);
    // Resolving the Reflexive Trigger asks which up to two to ready.
    while (game.state.pendingDecision === null && game.state.chain.items.length > 0) {
      game.passBoth();
    }
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly CardInstanceId[];
    expect(options).toEqual(tokens);
    game.decide([...options]);
    expect(game.state.cards[tokens[0]!]!.exhausted).toBe(false);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("lets the controller choose zero, one or both of two tokens", () => {
    for (const pickCount of [0, 1, 2]) {
      const game = makeGame({ p1: { hand: [spell.id], base: [equipment.id, equipment.id] } }, defs);
      game.play(spell.id);
      let offered: readonly CardInstanceId[] = [];
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") {
          offered = decision.options as readonly CardInstanceId[];
          return [...offered.slice(0, pickCount)];
        }
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      const tokens = soldiers(game);
      expect(tokens).toHaveLength(2);
      expect(offered).toHaveLength(2);
      expect(tokens.filter((id) => game.state.cards[id]!.exhausted === false)).toHaveLength(
        pickCount,
      );
    }
  });

  it("plays none with zero Equipment and asks no decision", () => {
    const none = makeGame({ p1: { hand: [spell.id] }, p2: { base: [equipment.id] } }, defs);
    none.play(spell.id);
    driveWith(none, () => {
      throw new Error("No decision expected");
    });
    expect(soldiers(none)).toHaveLength(0);
  });
});
