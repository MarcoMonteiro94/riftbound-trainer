import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

const minefield = free("Hexplosive Minefield");
const bomb = free("Bomb");
const defs = defsOf(minefield, bomb);

describe("Hexplosive Minefield: kill any number of friendly Bomb tokens; at end of turn play that many Bombs to one battlefield.", () => {
  it("kills the chosen Bombs now and plays as many fresh ones at end of turn", () => {
    const game = makeGame({ p1: { hand: [minefield.id], base: [bomb.id, bomb.id] } }, defs);
    const [a, b] = namedIn(game, "p1", "base", bomb.id);
    game.edit((draft) => {
      draft.players.p1.base = [];
      draft.battlefields[0]!.gear = [a!, b!];
      draft.cards[a!]!.token = true;
      draft.cards[b!]!.token = true;
    });
    game.play(minefield.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return decision.options.slice(0, 2);
      if (decision.kind === "orderItems") return [...(decision.options as string[])];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.battlefields[0]!.gear).toHaveLength(0);
    expect(game.state.battlefields[1]!.gear).toHaveLength(0);
    game.apply({ type: "endTurn", seat: "p1" } as never);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      if (decision.kind === "orderItems") return [...(decision.options as string[])];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const bombs = [0, 1].flatMap((i) => game.state.battlefields[i]!.gear);
    for (const id of bombs) {
      expect(game.state.cards[id]).toMatchObject({ token: true, controller: "p1" });
      expect(game.defs[game.state.cards[id]!.defId]!.name).toBe("Bomb");
    }
    expect(bombs).toHaveLength(2);
  });

  it("choosing none kills nothing and plays no Bombs", () => {
    const game = makeGame({ p1: { hand: [minefield.id], base: [bomb.id] } }, defs);
    const [a] = namedIn(game, "p1", "base", bomb.id);
    game.edit((draft) => {
      draft.players.p1.base = [];
      draft.battlefields[0]!.gear = [a!];
      draft.cards[a!]!.token = true;
    });
    game.play(minefield.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.battlefields[0]!.gear).toEqual([a]);
  });
});
