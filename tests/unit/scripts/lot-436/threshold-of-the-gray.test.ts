import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const threshold = def("Threshold of the Gray");
const unit = free("Vanguard Sergeant");
const filler = free("Gust");
const defs = defsOf(threshold, unit, filler);

function stage(fieldIndex: 0 | 1) {
  const game = makeGame(
    {
      p1: { base: [unit.id], mainDeck: Array<string>(4).fill(filler.id) },
      p2: { base: [unit.id], mainDeck: Array<string>(4).fill(filler.id) },
    },
    defs,
  );
  becomeField(game, 0, "Threshold of the Gray", "p1");
  const [attacker] = namedIn(game, "p1", "base", unit.id);
  const [defender] = namedIn(game, "p2", "base", unit.id);
  placeAt(game, fieldIndex, "p2", [defender!]);
  return { game, attacker: attacker!, defender: defender! };
}

function combatAt(index: 0 | 1): Game {
  const { game, attacker } = stage(index);
  attack(game, [attacker], index);
  settle(game);
  resolveAll(game);
  return game;
}

describe("Threshold of the Gray: When combat starts here, the attacker and defender each [Add] 1 Energy.", () => {
  it("is registered with the combat-start trigger and both Adds", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Threshold of the Gray")).toBe(true);
    expect(CARD_SCRIPTS["Threshold of the Gray"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "combatStarted", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "add", energy: 1, player: "you" },
          { kind: "add", energy: 1, player: "opponent" },
        ],
      },
    });
  });

  it("adds 1 Energy to the attacker and 1 Energy to the defender", () => {
    const game = combatAt(0);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p2.energy).toBe(1);
  });

  it("does not trigger when combat starts at another battlefield", () => {
    const game = combatAt(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p2.energy).toBe(0);
  });
});
