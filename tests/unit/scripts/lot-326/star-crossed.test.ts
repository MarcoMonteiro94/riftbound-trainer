import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, rejectionOf } from "./helpers";

const star = free("Star-Crossed");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(star, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Star-Crossed: [Reaction]. Return a friendly unit and an enemy unit to their owners' hands.", () => {
  it("is registered with both unit targets", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Star-Crossed")).toBe(true);
    expect(CARD_SCRIPTS["Star-Crossed"]!.effect).toMatchObject({ kind: "sequence" });
  });

  it("has Reaction from the printed card", () => {
    const game = makeGame({ p1: { hand: [star.id] } }, defs);
    const [spell] = namedIn(game, "p1", "hand", star.id);
    expect(keywordsOf(game.state, game.defs, spell!, providers).map(({ id }) => id)).toContain(
      "reaction",
    );
  });

  it("returns the chosen friendly unit and enemy unit to their owners' hands", () => {
    const game = makeGame(
      {
        p1: { hand: [star.id], base: [sergeant.id, poro.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const [friendlyPoro] = namedIn(game, "p1", "base", poro.id);
    const [enemySergeant] = namedIn(game, "p2", "base", sergeant.id);
    game.play(star.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(friendlyPoro!)) return [friendlyPoro!];
        if (options.includes(enemySergeant!)) return [enemySergeant!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
  });

  it("rejects when there is no friendly or no enemy unit", () => {
    const noEnemy = makeGame({ p1: { hand: [star.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(star.id)).code).toBe("no_legal_targets");

    const noFriendly = makeGame({ p1: { hand: [star.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(star.id)).code).toBe("no_legal_targets");
  });
});
