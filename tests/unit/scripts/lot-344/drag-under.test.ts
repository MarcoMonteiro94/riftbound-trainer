import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  playOut,
  rejectionOf,
  resolveAll,
  setPool,
  toTrash,
  trashGate,
} from "./helpers";

const dragUnder = def("Drag Under");
const gate = trashGate("spell");
const sergeant = def("Vanguard Sergeant");
const defs = defsOf(dragUnder, gate, sergeant);

describe("Drag Under: [Action]. Costs 2 Energy less outside your hand. Kill a unit at a battlefield.", () => {
  it("is registered with the cost modifier and the kill at a battlefield", () => {
    expect(CARD_SCRIPTS["Drag Under"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "playOrigin", origin: "hand", different: true },
      effects: [{ affects: "self", op: { kind: "modifyCost", discount: { amount: 2 } } }],
    });
    expect(CARD_SCRIPTS["Drag Under"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", location: "battlefield" } },
        { kind: "kill", target: { bound: "unit" } },
      ],
    });
    expect(dragUnder.energyCost).toBe(5);
  });

  it("kills a unit at a battlefield for its 5 Energy cost", () => {
    const game = makeGame({ p1: { hand: [dragUnder.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 5, { order: 1 });
    game.play(dragUnder.id);
    playOut(game, { pick: () => [enemy!] });
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", dragUnder.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("rejects when there is no unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [dragUnder.id] }, p2: { base: [sergeant.id] } }, defs);
    setPool(game, 5);
    expect(rejectionOf(() => game.play(dragUnder.id)).code).toBe("no_legal_targets");
  });

  it("costs 2 Energy less when played from the trash", () => {
    const game = makeGame(
      {
        p1: { base: [gate.id], hand: [dragUnder.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    const handCard = game.state.players.p1.hand[0]!;
    const trashed = toTrash(game, handCard, "p1");
    setPool(game, 3, { order: 1 });
    game.apply({ type: "playCard", seat: "p1", cardId: trashed });
    playOut(game, { pick: () => [enemy!] });
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects the discounted cost from the trash without 3 Energy", () => {
    const game = makeGame(
      {
        p1: { base: [gate.id], hand: [dragUnder.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    const handCard = game.state.players.p1.hand[0]!;
    const trashed = toTrash(game, handCard, "p1");
    setPool(game, 2);
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: trashed })).code,
    ).toBe("cannot_pay_cost");
    resolveAll(game);
  });
});
