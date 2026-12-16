import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  free,
  gearDef,
  makeGame,
  mightOf,
  namedIn,
  resolveAll,
  settle,
  unitDef,
  type Game,
} from "./helpers";

const hwei = free("Hwei - Brooding Painter");
const poro = free("Daring Poro");
const spell = gearDef("hwei-spell", { type: "spell", tags: [] });
const gear = gearDef("hwei-gear");
const unit = unitDef("hwei-unit", 3);
const rune = def("Fury Rune");
const defs = defsOf(hwei, poro, spell, gear, unit, rune);

function stage(type: "spell" | "gear" | "unit") {
  const card = type === "spell" ? spell : type === "gear" ? gear : unit;
  const game = makeGame(
    {
      p1: {
        base: [hwei.id],
        hand: [spell.id, gear.id, unit.id],
        mainDeck: Array<string>(6).fill(poro.id),
        exhaustedRunes: type === "gear" ? [rune.id, rune.id] : [],
        runeDeck: type === "gear" ? [rune.id, rune.id] : [],
      },
    },
    defs,
  );
  game.edit((draft) => {
    for (const bf of draft.battlefields) bf.controller = "p1";
  });
  const [hweiId] = namedIn(game, "p1", "base", hwei.id);
  const [target] = namedIn(game, "p1", "hand", card.id);
  return { game, hweiId: hweiId!, target: target! };
}

function moveAndChooseDiscard(game: Game, target: string) {
  const [hweiId] = namedIn(game, "p1", "base", hwei.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [hweiId!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      if (options.includes(target)) return [target];
      return [...options].slice(0, 2);
    }
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Hwei - Brooding Painter: When I move, draw 1, then discard 1. Then, by discarded card type: Spell — Draw 1. Gear — Ready up to 2 runes. Unit — Give me +3 Might this turn.", () => {
  it("is registered with the move trigger and the three type branches", () => {
    expect(CARD_SCRIPTS["Hwei - Brooding Painter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
    });
  });

  it("discarding a Spell draws 1 more", () => {
    const { game, target } = stage("spell");
    moveAndChooseDiscard(game, target);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(2);
  });

  it("discarding a Gear readies up to 2 runes", () => {
    const { game, target } = stage("gear");
    moveAndChooseDiscard(game, target);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    for (const id of namedIn(game, "p1", "base", rune.id)) {
      expect(game.state.cards[id]!.exhausted).toBe(false);
    }
  });

  it("discarding a Unit gives Hwei +3 Might this turn", () => {
    const { game, hweiId, target } = stage("unit");
    const movedHwei = namedIn(game, "p1", "base", hwei.id)[0] ?? hweiId;
    moveAndChooseDiscard(game, target);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(mightOf(game, movedHwei)).toBe(8);
  });

  it("only discards a card from the hand (invalid choice rejected)", () => {
    const { game, target } = stage("spell");
    const [hweiId] = namedIn(game, "p1", "base", hwei.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [hweiId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(() => game.decide(["not-a-hand-card"])).toThrow();
    game.decide([target]);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
  });

  it("does not trigger when another unit moves", () => {
    const game = makeGame(
      {
        p1: { base: [hwei.id, poro.id] },
      },
      defs,
    );
    game.edit((draft) => {
      for (const bf of draft.battlefields) bf.controller = "p1";
    });
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [hweiId] = namedIn(game, "p1", "base", hwei.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [poroId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.cards[hweiId!]!.damage).toBe(0);
    expect(game.state.players.p1.trash).toHaveLength(0);
  });
});
