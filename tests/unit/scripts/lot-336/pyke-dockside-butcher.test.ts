import { describe, expect, it } from "vitest";
import { hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  mightOf,
  type Game,
} from "./helpers";
import { DEFAULT_RULES } from "@/lib/sim/engine";

const pyke = free("Pyke - Dockside Butcher");
const defs = defsOf(pyke);
const providers = DEFAULT_RULES.effectProviders;

function play(paid: boolean | null): Game {
  const game = makeGame({ p1: { hand: [pyke.id] } }, defs);
  setPool(game, 3, { fury: paid === null ? 0 : 1 });
  game.play(pyke.id);
  if (paid !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(paid);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  resolveAll(game);
  return game;
}

describe("Pyke - Dockside Butcher: [Hidden], [Ganking]; pay [fury] to enter ready with +2 Might this turn.", () => {
  it("is registered with Hidden, Ganking and the optional Fury cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pyke - Dockside Butcher")).toBe(true);
    expect(CARD_SCRIPTS["Pyke - Dockside Butcher"]!.keywords).toEqual([
      { id: "hidden" },
      { id: "ganking" },
    ]);
    expect(CARD_SCRIPTS["Pyke - Dockside Butcher"]!.additionalCosts).toMatchObject([
      { id: "power", optional: true, cost: { power: ["fury"] } },
    ]);
  });

  it("pays Fury to ready itself and gain +2 Might this turn", () => {
    const game = play(true);
    const [unit] = namedIn(game, "p1", "base", pyke.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(mightOf(game, unit!)).toBe(4);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(hasKeyword(game.state, game.defs, unit!, "hidden", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "ganking", providers)).toBe(true);
  });

  it("declining or lacking Fury enters exhausted with its printed Might", () => {
    const declined = play(false);
    const [dUnit] = namedIn(declined, "p1", "base", pyke.id);
    expect(declined.state.cards[dUnit!]!.exhausted).toBe(true);
    expect(mightOf(declined, dUnit!)).toBe(2);
    expect(declined.state.runePools.p1.power.fury ?? 0).toBe(1);

    const broke = play(null);
    const [bUnit] = namedIn(broke, "p1", "base", pyke.id);
    expect(broke.state.cards[bUnit!]!.exhausted).toBe(true);
    expect(mightOf(broke, bUnit!)).toBe(2);
  });
});
