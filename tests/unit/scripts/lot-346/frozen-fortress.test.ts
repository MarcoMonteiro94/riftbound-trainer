import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const fortress = free("Frozen Fortress");
const unit = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(fortress, unit, gust);

function staged() {
  const game = makeGame(
    {
      p1: { base: [unit.id, unit.id, unit.id], mainDeck: Array<string>(8).fill(gust.id) },
      p2: { base: [unit.id], mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Frozen Fortress", null);
  const p1Base = namedIn(game, "p1", "base", unit.id);
  const p2Base = namedIn(game, "p2", "base", unit.id);
  placeAt(game, 0, "p1", [p1Base[0]!]);
  placeAt(game, 0, "p2", [p2Base[0]!]);
  placeAt(game, 1, "p1", [p1Base[1]!]);
  return {
    game,
    here: [p1Base[0]!, p2Base[0]!],
    base: p1Base[2]!,
    otherField: p1Base[1]!,
  };
}

function finishTurn(game: Game, seat: "p1" | "p2") {
  game.apply({ type: "endTurn", seat });
  settle(game);
  resolveAll(game);
}

const damage = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;

describe("Frozen Fortress: At the start of each player's Beginning Phase, deal 1 to each unit here.", () => {
  it("is registered with the phaseStarted beginning trigger and a deal 1 here", () => {
    expect(CARD_SCRIPTS["Frozen Fortress"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: { kind: "deal", target: { type: "unit", location: "here" }, amount: 1 },
    });
  });

  it("deals 1 to every unit here at each player's Beginning Phase, not elsewhere", () => {
    const { game, here, base, otherField } = staged();
    finishTurn(game, "p1");
    for (const id of here) expect(damage(game, id)).toBe(1);
    expect(damage(game, base)).toBe(0);
    expect(damage(game, otherField)).toBe(0);
    // Ending p2's turn heals all units; p1's Beginning Phase deals 1 again.
    finishTurn(game, "p2");
    for (const id of here) expect(damage(game, id)).toBe(1);
    expect(damage(game, base)).toBe(0);
    expect(damage(game, otherField)).toBe(0);
  });

  it("does not trigger when the battlefield is not in play", () => {
    const game = makeGame(
      {
        p1: { base: [unit.id], mainDeck: Array<string>(8).fill(gust.id) },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    const [p1Unit] = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p1", [p1Unit!]);
    finishTurn(game, "p1");
    expect(damage(game, p1Unit!)).toBe(0);
  });
});
