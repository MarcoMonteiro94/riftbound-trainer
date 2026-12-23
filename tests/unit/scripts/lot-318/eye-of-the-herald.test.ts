import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const card = def("Eye of the Herald");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Eye of the Herald: [Equip] [order].", () => {
  it("is registered with the Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eye of the Herald")).toBe(true);
    expect(CARD_SCRIPTS["Eye of the Herald"]!.keywords).toEqual([
      { id: "equip", value: { power: ["order"] } },
    ]);
  });

  it("pays [order] and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.order).toBe(0);
  });

  it("plays a Recruit when the equipped unit moves to a battlefield and again on returning to Base", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id], hand: [card.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);

    const moveTo = (
      destination: { kind: "battlefield"; id: string } | { kind: "base"; seat: "p1" },
    ) => {
      game.edit((draft) => {
        draft.cards[target!]!.exhausted = false;
      });
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [target!],
        destination,
      });
      resolveAll(game);
    };

    moveTo({ kind: "battlefield", id: game.state.battlefields[0]!.card });
    // Moving into the battlefield opened a Showdown (a Standard Move waits): both players pass Focus.
    for (const seat of ["p1", "p2"] as const) {
      if (game.state.showdown !== null) game.apply({ type: "passFocus", seat });
    }
    resolveAll(game);
    const recruits = (game: Game) =>
      [...game.state.players.p1.base, ...game.state.battlefields.flatMap((bf) => bf.units)].filter(
        (id) => game.state.cards[id]?.defId === "token:Recruit",
      );
    expect(recruits(game)).toHaveLength(1);
    expect(
      game.state.battlefields[0]!.units.filter(
        (id) => game.state.cards[id]?.defId === "token:Recruit",
      ),
    ).toHaveLength(1);

    moveTo({ kind: "base", seat: "p1" });
    expect(recruits(game)).toHaveLength(2);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(1);
  });

  it("has no legal target when it controls no unit", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("no_legal_targets");
  });
});
