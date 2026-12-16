import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  playOut,
  resolveAll,
} from "./helpers";

const enforcer = free("Corrupt Enforcer");
const poro = free("Daring Poro");
const gust = free("Gust");
const weak = dummy("weak", 1);
const defs = defsOf(enforcer, poro, gust, weak);

describe("Corrupt Enforcer: moving to a battlefield discards 1; winning a combat draws 1.", () => {
  it("is registered with the move and win-combat triggers", () => {
    expect(CARD_SCRIPTS["Corrupt Enforcer"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: {
          event: "unitMoved",
          filter: { self: true },
          destination: { type: "battlefield" },
        },
        effect: { kind: "discard", amount: 1 },
      },
      {
        kind: "triggered",
        trigger: { event: "combatEnded", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    ]);
  });

  it("discards 1 when it moves to a battlefield", () => {
    const game = makeGame({ p1: { base: [enforcer.id], hand: [poro.id, poro.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", enforcer.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [id!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    playOut(game);
    expect(game.state.players.p1.trash).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(1);
  });

  it("does not discard when it moves to base", () => {
    const game = makeGame({ p1: { base: [enforcer.id], hand: [poro.id, poro.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", enforcer.id);
    placeAt(game, 0, "p1", [id!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [id!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(2);
  });

  it("draws 1 when it wins a combat", () => {
    const game = makeGame(
      {
        p1: { base: [enforcer.id], hand: [poro.id], mainDeck: [gust.id] },
        p2: { base: [weak.id] },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", enforcer.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [id!]);
    playOut(game);
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    playOut(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
  });
});
