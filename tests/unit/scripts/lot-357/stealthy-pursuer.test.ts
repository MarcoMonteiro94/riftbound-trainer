import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "../lot-315/helpers";

const pursuer = free("Stealthy Pursuer");
const poro = free("Daring Poro");
const defs = defsOf(pursuer, poro);

function moveToBase(game: Game, seat: "p1" | "p2", unit: string) {
  game.apply({
    type: "standardMove",
    seat,
    unitIds: [unit],
    destination: { kind: "base", seat },
  });
}

describe("Stealthy Pursuer: When a friendly unit moves from my location, I may be moved with it.", () => {
  it("is registered with a fromHere unitMoved trigger and a may", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stealthy Pursuer")).toBe(true);
    expect(CARD_SCRIPTS["Stealthy Pursuer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", fromHere: true },
      effect: { kind: "may", step: { kind: "move", units: "self" } },
    });
  });

  it("offers the may and moves the Pursuer with the friendly unit when accepted", () => {
    const game = makeGame({ p1: { base: [pursuer.id, poro.id] } }, defs);
    const [pursuerId] = namedIn(game, "p1", "base", pursuer.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [pursuerId!, poroId!]);
    moveToBase(game, "p1", poroId!);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.players.p1.base).toEqual(expect.arrayContaining([pursuerId!]));
    expect(game.state.players.p1.base).toContain(poroId!);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.cards[pursuerId!]!.exhausted).toBe(false);
  });

  it("stays when the may is declined", () => {
    const game = makeGame({ p1: { base: [pursuer.id, poro.id] } }, defs);
    const [pursuerId] = namedIn(game, "p1", "base", pursuer.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [pursuerId!, poroId!]);
    moveToBase(game, "p1", poroId!);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([pursuerId!]);
    expect(game.state.players.p1.base).toContain(poroId!);
  });

  it("does not trigger when the friendly unit moves from another location", () => {
    const game = makeGame({ p1: { base: [pursuer.id, poro.id] } }, defs);
    const [pursuerId] = namedIn(game, "p1", "base", pursuer.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [pursuerId!]);
    placeAt(game, 1, "p1", [poroId!]);
    moveToBase(game, "p1", poroId!);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.battlefields[0]!.units).toEqual([pursuerId!]);
  });

  it("does not trigger for an enemy unit moving from the same location", () => {
    const game = makeGame({ p1: { base: [pursuer.id] }, p2: { base: [poro.id] } }, defs);
    const [pursuerId] = namedIn(game, "p1", "base", pursuer.id);
    const [enemyId] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [pursuerId!, enemyId!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    moveToBase(game, "p2", enemyId!);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.battlefields[0]!.units).toEqual([pursuerId!]);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [pursuer.id, poro.id] } }, defs);
      const [pursuerId] = namedIn(game, "p1", "base", pursuer.id);
      const [poroId] = namedIn(game, "p1", "base", poro.id);
      placeAt(game, 0, "p1", [pursuerId!, poroId!]);
      moveToBase(game, "p1", poroId!);
      settle(game);
      answer(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
