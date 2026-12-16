import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const nami = free("Nami - Headstrong");
const poro = free("Daring Poro");
const defs = defsOf(nami, poro);

function playPaid(paid: boolean | null, withEnemy = true): Game {
  const game = makeGame(
    {
      p1: { hand: [nami.id] },
      p2: { base: withEnemy ? [poro.id] : [] },
    },
    defs,
  );
  setPool(game, 3, { calm: paid === null ? 0 : 1 });
  game.play(nami.id);
  if (paid !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(paid);
  }
  resolveAll(game);
  return game;
}

describe("Nami - Headstrong: pay [calm] to stun an enemy unit; when I hold, the next unit you play this turn enters ready and buffed.", () => {
  it("is registered with the optional Calm cost, stun trigger and hold trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Nami - Headstrong")).toBe(true);
    expect(CARD_SCRIPTS["Nami - Headstrong"]!.additionalCosts).toMatchObject([
      { id: "power", optional: true, cost: { power: ["calm"] } },
    ]);
    expect(CARD_SCRIPTS["Nami - Headstrong"]!.abilities).toMatchObject([
      { kind: "triggered", trigger: { event: "cardPlayed", filter: { self: true } } },
      { kind: "triggered", trigger: { event: "scored", method: "hold", filter: { self: true } } },
    ]);
  });

  it("pays Calm to stun an enemy unit", () => {
    const game = playPaid(true);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.runePools.p1.power.calm ?? 0).toBe(0);
  });

  it("declining or lacking Calm does not stun and leaves the Power", () => {
    const declined = playPaid(false);
    const [enemy] = namedIn(declined, "p2", "base", poro.id);
    expect(declined.state.cards[enemy!]!.stunned).not.toBe(true);
    expect(declined.state.runePools.p1.power.calm ?? 0).toBe(1);

    const broke = playPaid(null);
    const [brokeEnemy] = namedIn(broke, "p2", "base", poro.id);
    expect(broke.state.cards[brokeEnemy!]!.stunned).not.toBe(true);
  });

  it("does not stun when there is no enemy unit", () => {
    const game = playPaid(true, false);
    expect(namedIn(game, "p1", "base", nami.id)).toHaveLength(1);
    expect(game.state.runePools.p1.power.calm ?? 0).toBe(0);
  });

  it("on hold, readies and buffs the next friendly unit played this turn, only once", () => {
    const game = makeGame(
      {
        p1: {
          base: [nami.id],
          hand: [poro.id, poro.id],
          mainDeck: Array<string>(8).fill(poro.id),
        },
        p2: { mainDeck: Array<string>(8).fill(poro.id) },
      },
      defs,
    );
    const [namiId] = namedIn(game, "p1", "base", nami.id);
    placeAt(game, 0, "p1", [namiId!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    setPool(game, 4);
    game.play(poro.id);
    resolveAll(game);
    const played = namedIn(game, "p1", "base", poro.id);
    expect(played).toHaveLength(1);
    expect(game.state.cards[played[0]!]!.exhausted).toBe(false);
    expect(game.state.cards[played[0]!]!.counters?.buff).toBe(1);

    game.play(poro.id);
    resolveAll(game);
    const second = namedIn(game, "p1", "base", poro.id).find((id) => id !== played[0]!);
    expect(game.state.cards[second!]!.exhausted).toBe(true);
    expect(game.state.cards[second!]!.counters).toBeUndefined();
  });
});
