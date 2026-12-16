import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const masa = free("Masa, Crashing Thunder");
const poro = free("Daring Poro");
const defs = defsOf(masa, poro);

function playMasa(paid: boolean | null, atBattlefield = true): Game {
  const game = makeGame({ p1: { hand: [masa.id] }, p2: { base: [poro.id] } }, defs);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  if (atBattlefield) placeAt(game, 0, "p2", [enemy!]);
  setPool(game, 4, { order: paid === null ? 0 : 1 });
  game.play(masa.id);
  if (paid !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, paid);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  resolveAll(game);
  return game;
}

describe("Masa, Crashing Thunder: pay [order] as an additional cost; if paid, stun an enemy unit at a battlefield.", () => {
  it("is registered with the optional Order cost and the paid stun trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Masa, Crashing Thunder")).toBe(true);
    expect(CARD_SCRIPTS["Masa, Crashing Thunder"]!.additionalCosts).toMatchObject([
      { id: "power", optional: true, cost: { power: ["order"] } },
    ]);
    expect(CARD_SCRIPTS["Masa, Crashing Thunder"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("pays Order to stun an enemy unit at a battlefield", () => {
    const game = playMasa(true);
    const enemy = game.state.battlefields[0]!.units[0]!;
    expect(game.state.cards[enemy]!.stunned).toBe(true);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", masa.id)).toHaveLength(1);
  });

  it("declining or lacking Order does not stun", () => {
    const declined = playMasa(false);
    const enemy = declined.state.battlefields[0]!.units[0]!;
    expect(declined.state.cards[enemy]!.stunned).not.toBe(true);
    expect(declined.state.runePools.p1.power.order ?? 0).toBe(1);

    const broke = playMasa(null);
    const brokeEnemy = broke.state.battlefields[0]!.units[0]!;
    expect(broke.state.cards[brokeEnemy]!.stunned).not.toBe(true);
    expect(broke.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("cannot stun an enemy unit in a Base", () => {
    const game = playMasa(true, false);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    expect(game.state.cards[enemy!]!.stunned).not.toBe(true);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });
});
