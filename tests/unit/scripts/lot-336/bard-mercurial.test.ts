import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const bard = free("Bard - Mercurial");
const legend = def("Ahri - Nine-Tailed Fox");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(bard, legend, poro, sergeant);

/** One open battlefield (bf0); bf1 is controlled by p1, so only bf0 is open. */
function stage(paid: boolean, legendExhausted = false, openField = true): Game {
  const game = makeGame(
    {
      p1: {
        hand: [bard.id],
        base: [poro.id, sergeant.id],
        legend: legend.id,
      },
      p2: { base: [poro.id, poro.id] },
    },
    defs,
  );
  const [enemyA, enemyB] = namedIn(game, "p2", "base", poro.id);
  if (openField) placeAt(game, 1, "p2", [enemyA!]);
  else {
    placeAt(game, 0, "p2", [enemyA!]);
    placeAt(game, 1, "p2", [enemyB!]);
  }
  game.edit((draft) => {
    const legendId = draft.players.p1.legendZone[0]!;
    if (legendExhausted) draft.cards[legendId]!.exhausted = true;
  });
  setPool(game, 4, { mind: 1 });
  game.play(bard.id);
  if (!legendExhausted) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, paid);
  }
  if (paid && !legendExhausted) {
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        if (decision.options.includes(poroId!)) return [poroId!];
        return [decision.options[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
  } else {
    resolveAll(game);
  }
  return game;
}

describe("Bard - Mercurial: exhaust your legend as an additional cost; if paid, move any number of your units to an open battlefield.", () => {
  it("is registered with the optional legend exhaust and the paid move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bard - Mercurial")).toBe(true);
    expect(CARD_SCRIPTS["Bard - Mercurial"]!.additionalCosts).toMatchObject([
      {
        id: "legend",
        optional: true,
        cost: { exhaust: { filter: { type: "legend", controller: "friendly" } } },
      },
    ]);
  });

  it("exhausts the legend and moves any chosen units to the open battlefield", () => {
    const game = stage(true);
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
    const moved = game.state.battlefields[0]!.units;
    expect(moved).toHaveLength(1);
    expect(game.state.cards[moved[0]!]!.defId).toBe(poro.id);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });

  it("declining leaves the legend ready and the units in the base", () => {
    const game = stage(false);
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    expect(game.state.cards[legendId!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
  });

  it("does not offer the additional cost when the legend is already exhausted", () => {
    const game = stage(true, true);
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });

  it("cannot move when there is no open battlefield", () => {
    const game = stage(true, false, false);
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });
});
