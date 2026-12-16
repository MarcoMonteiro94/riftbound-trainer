import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const wall = free("Wind Wall");
const gust = free("Gust");
const poro = free("Daring Poro");
const defs = defsOf(wall, gust, poro);

function staged() {
  const game = makeGame(
    {
      p1: { hand: [gust.id], base: [poro.id], mainDeck: [] },
      p2: { hand: [wall.id], base: [poro.id], mainDeck: [] },
    },
    defs,
  );
  const [allyPoro] = namedIn(game, "p1", "base", poro.id);
  const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
  placeAt(game, 0, "p1", [allyPoro!]);
  placeAt(game, 1, "p2", [enemyPoro!]);
  game.play(gust.id);
  game.decide([enemyPoro!]);
  game.apply({ type: "passPriority", seat: "p1" });
  return { game, allyPoro: allyPoro!, enemyPoro: enemyPoro! };
}

describe("Wind Wall: [Reaction]. Counter a spell.", () => {
  it("is registered with the choose spell + counter steps", () => {
    expect(CARD_SCRIPTS["Wind Wall"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
        { kind: "counter", target: { bound: "spell" } },
      ],
    });
  });

  it("counters the spell on the chain", () => {
    const { game, enemyPoro } = staged();
    game.play(wall.id, { seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", wall.id)).toHaveLength(1);
    expect(game.state.battlefields[1]!.units).toContain(enemyPoro);
  });

  it("rejects when there is no spell on the chain", () => {
    const game = makeGame({ p1: { hand: [wall.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(wall.id)).code).toBe("no_legal_targets");
  });

  it("does not counter a unit, only a spell", () => {
    const game = makeGame({ p1: { hand: [wall.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(wall.id)).code).toBe("no_legal_targets");
  });
});
