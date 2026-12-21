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
} from "./helpers";

const hwei = free("Hwei - Brooding Painter");
const poro = free("Daring Poro");
const spell = gearDef("hwei-spell", { type: "spell", tags: [] });
const gear = gearDef("hwei-gear");
const unit = unitDef("hwei-unit", 3);
const porobot = free("Patched Porobot");
const rune = def("Fury Rune");
const defs = defsOf(hwei, poro, spell, gear, unit, porobot, rune);

function stage(type: "spell" | "gear" | "unit") {
  const card = type === "spell" ? spell : type === "gear" ? gear : unit;
  const game = makeGame(
    {
      p1: {
        base: [hwei.id],
        hand: [spell.id, gear.id, unit.id],
        mainDeck: Array<string>(6).fill(poro.id),
        exhaustedRunes: [rune.id, rune.id],
        runeDeck: [rune.id, rune.id],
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

describe("Hwei - Brooding Painter: When I move, draw 1, then discard 1. Then, by discarded card type: Spell — Draw 1. Gear — Ready up to 2 runes. Unit — Give me +3 Might this turn.", () => {
  it("is registered with the move trigger and the three type branches", () => {
    expect(CARD_SCRIPTS["Hwei - Brooding Painter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
    });
  });

  it("discarding a Spell draws 1 more, never asks for runes and leaves them exhausted", () => {
    const { game, target } = stage("spell");
    const runeIds = namedIn(game, "p1", "base", rune.id);
    const [hweiId] = namedIn(game, "p1", "base", hwei.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [hweiId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect(decision.options as readonly string[]).toContain(target);
    for (const id of runeIds) expect(decision.options as readonly string[]).not.toContain(id);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    game.decide([target]);
    driveWith(game, (next) => {
      if (next.kind === "chooseObjects") throw new Error("Unexpected choice after the discard");
      if (next.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${next.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(2);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    for (const id of runeIds) expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("discarding a Gear readies up to 2 runes, asking only after the discard and targeting the runes at trigger finalization", () => {
    const { game, target } = stage("gear");
    const runeIds = namedIn(game, "p1", "base", rune.id);
    const [hweiId] = namedIn(game, "p1", "base", hwei.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [hweiId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    const discard = game.state.pendingDecision!;
    expect(discard).toMatchObject({ kind: "chooseObjects" });
    expect(discard.options as readonly string[]).toContain(target);
    for (const id of runeIds) expect(discard.options as readonly string[]).not.toContain(id);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    game.decide([target]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(game.state.pendingDecision!.options as readonly string[])].sort()).toEqual(
      [...runeIds].sort(),
    );
    expect(game.state.pendingDecision).toMatchObject({ params: { min: 0, max: 2 } });
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    game.decide(runeIds);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(2);
    driveWith(game, (next) => {
      if (next.kind === "chooseObjects") throw new Error("Unexpected choice after the runes");
      if (next.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${next.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(2);
    for (const id of runeIds) expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("discarding a Unit gives Hwei +3 Might this turn, never asks for runes and leaves them exhausted", () => {
    const { game, hweiId, target } = stage("unit");
    const runeIds = namedIn(game, "p1", "base", rune.id);
    const movedHwei = namedIn(game, "p1", "base", hwei.id)[0] ?? hweiId;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [movedHwei],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect(decision.options as readonly string[]).toContain(target);
    for (const id of runeIds) expect(decision.options as readonly string[]).not.toContain(id);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    game.decide([target]);
    driveWith(game, (next) => {
      if (next.kind === "chooseObjects") throw new Error("Unexpected choice after the discard");
      if (next.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${next.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(mightOf(game, movedHwei)).toBe(8);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
    for (const id of runeIds) expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("discarding a Unit Gear triggers both Unit (+3 Might) and Gear (ready 2 runes) triggers, ordered by the controller, without playing the discarded card", () => {
    const game = makeGame(
      {
        p1: {
          base: [hwei.id],
          hand: [porobot.id],
          mainDeck: Array<string>(6).fill(poro.id),
          exhaustedRunes: [rune.id, rune.id],
          runeDeck: [rune.id, rune.id],
        },
      },
      defs,
    );
    game.edit((draft) => {
      for (const bf of draft.battlefields) bf.controller = "p1";
    });
    const [hweiId] = namedIn(game, "p1", "base", hwei.id);
    const [target] = namedIn(game, "p1", "hand", porobot.id);
    const runeIds = namedIn(game, "p1", "base", rune.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [hweiId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(game.state.pendingDecision!.options as readonly string[]).toContain(target);
    game.decide([target]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems" });
    const order = [...(game.state.pendingDecision!.options as readonly string[])];
    expect(order).toHaveLength(2);
    game.decide([...order].reverse());
    const seen: string[] = [];
    for (let guard = 0; guard < 30; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        seen.push(decision.kind);
        if (decision.kind === "chooseObjects") {
          expect([...(decision.options as readonly string[])].sort()).toEqual([...runeIds].sort());
          game.decide(runeIds);
          continue;
        }
        if (decision.kind === "yesNo") {
          game.decide(true);
          continue;
        }
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      break;
    }
    expect(seen).toEqual(["chooseObjects"]);
    expect(namedIn(game, "p1", "trash", porobot.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.turnCounters.drawn.p1).toBe(1);
    expect(mightOf(game, namedIn(game, "p1", "base", hwei.id)[0] ?? hweiId!)).toBe(8);
    for (const id of runeIds) expect(game.state.cards[id]!.exhausted).toBe(false);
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
