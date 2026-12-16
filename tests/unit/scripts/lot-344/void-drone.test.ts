import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  toTrash,
  trashGate,
} from "./helpers";

const drone = def("Void Drone");
const gate = trashGate("unit");
const defs = defsOf(drone, gate);

describe("Void Drone: I cost 2 Energy less to play from anywhere other than your hand.", () => {
  it("is registered with the play-origin cost modifier", () => {
    expect(CARD_SCRIPTS["Void Drone"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "playOrigin", origin: "hand", different: true },
      effects: [{ affects: "self", op: { kind: "modifyCost", discount: { amount: 2 } } }],
    });
    expect(drone.energyCost).toBe(3);
  });

  it("costs its full 3 Energy from hand", () => {
    const full = makeGame({ p1: { hand: [drone.id] } }, defs);
    setPool(full, 3);
    full.play(drone.id);
    resolveAll(full);
    expect(namedIn(full, "p1", "base", drone.id)).toHaveLength(1);
    expect(full.state.runePools.p1.energy).toBe(0);

    const cheap = makeGame({ p1: { hand: [drone.id] } }, defs);
    setPool(cheap, 1);
    expect(rejectionOf(() => cheap.play(drone.id)).code).toBe("cannot_pay_cost");
  });

  it("costs 2 Energy less when played from the trash", () => {
    const game = makeGame({ p1: { base: [gate.id], hand: [drone.id] } }, defs);
    const handCard = game.state.players.p1.hand[0]!;
    const trashed = toTrash(game, handCard, "p1");
    setPool(game, 1);
    game.apply({ type: "playCard", seat: "p1", cardId: trashed });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", drone.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects the discounted cost when 0 Energy is available", () => {
    const game = makeGame({ p1: { base: [gate.id], hand: [drone.id] } }, defs);
    const handCard = game.state.players.p1.hand[0]!;
    const trashed = toTrash(game, handCard, "p1");
    setPool(game, 0);
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: trashed })).code,
    ).toBe("cannot_pay_cost");
  });
});
