import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const mel = free("Mel - Defiant Soul");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(mel, poro, sergeant, gust);

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

describe("Mel - Defiant Soul: [Empower] — Discard a spell. When I become [Empowered], banish an enemy unit at a battlefield with 3 Might or less.", () => {
  it("is registered with the discard-spell Empower cost and the became-Empowered trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mel - Defiant Soul")).toBe(true);
    expect(CARD_SCRIPTS["Mel - Defiant Soul"]!.keywords).toEqual([
      { id: "empower", value: { discard: { count: 1, filter: { type: "spell" } } } },
    ]);
    expect(CARD_SCRIPTS["Mel - Defiant Soul"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
    });
  });

  it("discards a spell to Empower and banishes an enemy unit with Might 3 or less at a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [mel.id], hand: [gust.id, poro.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", mel.id);
    const [spell] = namedIn(game, "p1", "hand", gust.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    const [big] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!, big!]);
    activate(game, unit!);
    if (game.state.pendingDecision?.kind === "chooseObjects") {
      expect(optionsOf(game)).toEqual([spell!]);
      game.decide([spell!]);
    }
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "banishment", poro.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toContain(big);
  });

  it("does not banish units over 3 Might or outside a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [mel.id], hand: [gust.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", mel.id);
    const [spell] = namedIn(game, "p1", "hand", gust.id);
    const [inBase] = namedIn(game, "p2", "base", poro.id);
    const [big] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [big!]);
    activate(game, unit!);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([spell!]);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(namedIn(game, "p2", "base", poro.id)).toContain(inBase);
    expect(game.state.battlefields[0]!.units).toContain(big);
  });

  it("rejects the Empower activation without a spell in hand", () => {
    const game = makeGame({ p1: { base: [mel.id], hand: [poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", mel.id);
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
    expect(game.state.cards[unit!]!.empowered).toBeFalsy();
  });
});
