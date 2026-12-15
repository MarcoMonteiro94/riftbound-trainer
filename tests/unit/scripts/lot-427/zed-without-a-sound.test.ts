import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const zed = free("Zed - Without a Sound");
const poro = free("Daring Poro");
const defs = defsOf(zed, poro);
const providers = DEFAULT_RULES.effectProviders;

function activateSwap(game: Game, zedId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: zedId as never,
    abilityId: "swapWithShadowClone",
  });
}

describe("Zed - Without a Sound", () => {
  it("is registered with the conquer token trigger and the Action swap", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zed - Without a Sound")).toBe(true);
    const abilities = CARD_SCRIPTS["Zed - Without a Sound"]!.abilities;
    expect(abilities).toHaveLength(2);
    expect(abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "playToken", token: "Shadow Clone", count: 1, location: "base" },
    });
    expect(abilities[1]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { energy: 1, power: ["chaos"] },
    });
    const effect = abilities[1]!.kind === "activated" ? abilities[1]!.effect : undefined;
    expect(effect?.kind).toBe("sequence");
    if (effect?.kind === "sequence") {
      expect(effect.steps).toHaveLength(3);
      expect(effect.steps[0]).toMatchObject({
        kind: "choose",
        filter: { type: "unit", controller: "friendly", name: "Shadow Clone" },
      });
    }
  });

  it("plays a 0 Might Shadow Clone token to the base when Zed conquers", () => {
    const game = makeGame({ p1: { base: [zed.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", zed.id);
    conquerWith(game, [unit!]);
    resolveAll(game);
    const [clone] = namedIn(game, "p1", "base", "token:Shadow Clone");
    expect(clone).toBeDefined();
    expect(game.state.cards[clone!]).toMatchObject({ token: true, controller: "p1" });
    expect(getMight(game.state, game.defs, clone!, providers)).toBe(0);
  });

  it("moves Zed and a friendly Shadow Clone to each other's locations", () => {
    const game = makeGame({ p1: { base: [zed.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", zed.id);
    conquerWith(game, [unit!]);
    resolveAll(game);
    const [clone] = namedIn(game, "p1", "base", "token:Shadow Clone");
    expect(game.state.battlefields[0]!.units).toEqual([unit]);
    expect(game.state.players.p1.base).toContain(clone);

    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.chaos = 1;
    });
    activateSwap(game, unit!);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([clone]);
    expect(game.state.players.p1.base).toContain(unit);
    expect(game.state.players.p1.base).not.toContain(clone);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("rejects the swap without a friendly Shadow Clone to choose", () => {
    const game = makeGame({ p1: { base: [zed.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", zed.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.chaos = 1;
    });
    expect(rejectionOf(() => activateSwap(game, unit!)).code).toBe("no_legal_targets");
  });

  it("does not offer an enemy Shadow Clone as the target", () => {
    const game = makeGame({ p1: { base: [zed.id] }, p2: { base: ["token:Shadow Clone"] } }, defs);
    const [unit] = namedIn(game, "p1", "base", zed.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.chaos = 1;
    });
    expect(rejectionOf(() => activateSwap(game, unit!)).code).toBe("no_legal_targets");
  });

  it("is an Action, so it cannot be activated on the opponent's turn", () => {
    const game = makeGame({ p1: { base: [zed.id, "token:Shadow Clone"] } }, defs);
    const [unit] = namedIn(game, "p1", "base", zed.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.chaos = 1;
    });
    opponentsTurn(game);
    expect(rejectionOf(() => activateSwap(game, unit!)).code).toBe("invalid_timing");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [zed.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", zed.id);
      conquerWith(game, [unit!]);
      resolveAll(game);
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.chaos = 1;
      });
      activateSwap(game, unit!);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
