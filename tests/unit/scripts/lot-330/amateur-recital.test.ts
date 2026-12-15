import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const recital = free("Amateur Recital");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(recital, sergeant, poro, gust);

function holdWith(units: { p1?: number; p2?: number }) {
  const game = makeGame(
    {
      p1: {
        base: [...Array.from({ length: units.p1 ?? 0 }, () => sergeant.id), poro.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        base: Array.from({ length: units.p2 ?? 0 }, () => sergeant.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Amateur Recital", "p1");
  const p1Units = namedIn(game, "p1", "base", sergeant.id);
  const p2Units = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p1", [...p1Units.slice(0, units.p1 ?? 0), ...p2Units.slice(0, units.p2 ?? 0)]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  return { game, p1Units, p2Units };
}

describe("Amateur Recital: When you hold here, you may move a unit at a battlefield to its base.", () => {
  it("is registered with the optional hold trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Amateur Recital")).toBe(true);
    expect(CARD_SCRIPTS["Amateur Recital"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", location: "battlefield" } },
          { kind: "move", to: { baseOf: { bound: "unit" } } },
        ],
      },
    });
  });

  it("moves the chosen unit at a battlefield to its controller's base", () => {
    const { game, p1Units, p2Units } = holdWith({ p1: 1, p2: 1 });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([p1Units[0]!, p2Units[0]!].sort());
    game.decide([p2Units[0]!]);
    resolveAll(game);
    expect(game.state.players.p2.base).toContain(p2Units[0]);
    expect(game.state.battlefields[0]!.units).not.toContain(p2Units[0]);
    expect(game.state.battlefields[0]!.units).toContain(p1Units[0]);
  });

  it("declining leaves the unit at the battlefield", () => {
    const { game, p1Units } = holdWith({ p1: 1 });
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(p1Units[0]);
    expect(game.state.players.p1.base).not.toContain(p1Units[0]);
  });

  it("does not offer units at a base as targets", () => {
    const { game, p1Units } = holdWith({ p1: 1 });
    settle(game);
    answer(game, true);
    settle(game);
    // Only the battlefield unit is a legal target, so the choice is automatic.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(p1Units[0]);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });
});
