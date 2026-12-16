import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  handToTrash,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
} from "./helpers";

const execution = free("Public Execution");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(execution, poro, sergeant);

describe("Public Execution: Choose a friendly unit. Kill an enemy unit with less Might than it. [Flow] [5][rainbow][rainbow].", () => {
  it("is registered with Flow 5 rainbow rainbow and the kill-less-Might effect", () => {
    expect(CARD_SCRIPTS["Public Execution"]!.keywords).toEqual([
      { id: "flow", value: { energy: 5, power: ["A", "A"] } },
    ]);
    expect(CARD_SCRIPTS["Public Execution"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "friendly" },
        {
          kind: "choose",
          filter: {
            controller: "enemy",
            mightVsBound: { op: "lt", bound: { bound: "friendly" } },
          },
          bind: "enemy",
        },
        { kind: "kill", target: { bound: "enemy" } },
      ],
    });
  });

  it("kills only an enemy unit with less Might than the chosen friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [execution.id], base: [sergeant.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [enemyPoro, enemySergeant] = namedIn(game, "p2", "base", poro.id).concat(
      namedIn(game, "p2", "base", sergeant.id),
    );
    expect(enemyPoro).toBeDefined();
    expect(enemySergeant).toBeDefined();
    game.play(execution.id);
    // Friendly Sergeant (4) only makes the 2-Might Poro legal; the equal Sergeant is not.
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
  });

  it("rejects with no friendly unit or with no enemy unit of lower Might", () => {
    const noFriendly = makeGame({ p1: { hand: [execution.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(execution.id)).code).toBe("no_legal_targets");

    const noneLighter = makeGame(
      { p1: { hand: [execution.id], base: [poro.id] }, p2: { base: [poro.id, sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => noneLighter.play(execution.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost, kills and is banished", () => {
    const game = makeGame(
      { p1: { hand: [execution.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", execution.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.universal = 2;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) {
      game.decide([namedIn(game, "p2", "base", poro.id)[0]!]);
    }
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(namedIn(game, "p1", "banishment", execution.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
  });

  it("rejects the Flow play without enough rainbow power", () => {
    const game = makeGame(
      { p1: { hand: [execution.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", execution.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.universal = 1;
    });
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: inTrash })).code,
    ).toBe("cannot_pay_cost");
  });
});
