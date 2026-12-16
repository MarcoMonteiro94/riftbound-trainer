import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const wolf = def("Stalking Wolf");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(wolf, poro, sergeant);

function stage() {
  const game = makeGame(
    { p1: { hand: [wolf.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
    defs,
  );
  const [poroId] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [poroId!]);
  const field = game.state.battlefields[0]!.card;
  // The battlefield is held by the opponent: only Ambush and the paid-object
  // permission let Stalking Wolf be played there.
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p2";
    draft.cards[field]!.controller = "p2";
  });
  setPool(game, 4, { order: 1 });
  return { game, poroId: poroId!, field };
}

describe("Stalking Wolf: [Ambush]. As an additional cost, kill a Bird, Cat, Dog or Poro you control. You may play me to its battlefield.", () => {
  it("is registered with Ambush, the mandatory tagged kill cost and the paid-object location permission", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stalking Wolf")).toBe(true);
    expect(CARD_SCRIPTS["Stalking Wolf"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Stalking Wolf"]!.additionalCosts).toMatchObject([
      {
        id: "kill",
        cost: {
          kill: {
            count: 1,
            filter: {
              type: "unit",
              controller: "friendly",
              anyOf: [
                { type: "unit", tags: ["Bird"] },
                { type: "unit", tags: ["Cat"] },
                { type: "unit", tags: ["Dog"] },
                { type: "unit", tags: ["Poro"] },
              ],
            },
          },
        },
      },
    ]);
    expect(CARD_SCRIPTS["Stalking Wolf"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: {
              kind: "permission",
              toLocation: "battlefield",
              locationOfPaidCost: "kill",
            },
          },
        ],
      },
    ]);
  });

  it("kills the matching unit and is played to its battlefield even with no other friendly unit there", () => {
    const { game, poroId, field } = stage();
    game.play(wolf.id, { location: { kind: "battlefield", id: field } });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    const played = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === wolf.id,
    );
    expect(played).toHaveLength(1);
    expect(game.state.cards[played[0]!]!.exhausted).toBe(true);
    expect(game.state.players.p1.base.some((id) => id === poroId)).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects the play without a legal tagged unit to kill", () => {
    const game = makeGame(
      { p1: { hand: [wolf.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    setPool(game, 4, { order: 1 });
    expect(rejectionOf(() => game.play(wolf.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(game, "p1", "hand", wolf.id)).toHaveLength(1);
  });

  it("offers only matching units for the kill cost", () => {
    const game = makeGame({ p1: { hand: [wolf.id], base: [poro.id, poro.id, sergeant.id] } }, defs);
    const poroIds = namedIn(game, "p1", "base", poro.id);
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    setPool(game, 4, { order: 1 });
    game.play(wolf.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const decision = game.state.pendingDecision as { options: readonly string[] };
    expect(decision.options).toContain(poroIds[0]);
    expect(decision.options).toContain(poroIds[1]);
    expect(decision.options).not.toContain(sergeantId);
    answer(game, [poroIds[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const { game, field } = stage();
      game.play(wolf.id, { location: { kind: "battlefield", id: field } });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
