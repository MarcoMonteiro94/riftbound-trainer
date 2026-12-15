import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, type Game } from "./helpers";

const snapjaws = free("Vicious Snapjaws");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(snapjaws, sergeant, vengeance);

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  drive(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Vicious Snapjaws: When another friendly unit dies, gain 1 XP.", () => {
  it("is registered with the friendly death trigger excluding itself", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vicious Snapjaws")).toBe(true);
    expect(CARD_SCRIPTS["Vicious Snapjaws"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", not: { self: true } },
      },
      effect: { kind: "gainXp", amount: 1 },
    });
  });

  it("gains 1 XP when another friendly unit dies, not when an enemy or itself dies", () => {
    const game = makeGame(
      {
        p1: { base: [snapjaws.id, sergeant.id], hand: [vengeance.id, vengeance.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    killWith(game, other!);
    expect(game.state.players.p1.xp).toBe(1);
    killWith(game, enemy!);
    expect(game.state.players.p1.xp).toBe(1);

    const selfDeath = makeGame(
      {
        p1: { base: [snapjaws.id], hand: [vengeance.id, vengeance.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [self] = namedIn(selfDeath, "p1", "base", snapjaws.id);
    killWith(selfDeath, self!);
    expect(selfDeath.state.players.p1.xp ?? 0).toBe(0);
  });
});
