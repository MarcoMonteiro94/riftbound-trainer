import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const rex = free("Ruined Rex");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(rex, poro, sergeant, vengeance);

describe("Ruined Rex: [Deathknell] Deal 4 to an enemy unit.", () => {
  it("is registered with the Deathknell target and Deal 4", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ruined Rex")).toBe(true);
    expect(CARD_SCRIPTS["Ruined Rex"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy" },
              count: { exact: 1 },
              bind: "target",
            },
            { kind: "deal", target: { bound: "target" }, amount: 4 },
          ],
        },
      },
    });
  });

  it("deals 4 to a chosen enemy unit when it dies", () => {
    const game = makeGame(
      {
        p1: { base: [rex.id], hand: [vengeance.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const [rexId] = namedIn(game, "p1", "base", rex.id);
    const [enemySergeant] = namedIn(game, "p2", "base", sergeant.id);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(rexId!)) return [rexId!];
        return [enemySergeant!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", rex.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[enemyPoro!]!.damage).toBe(0);
  });

  it("does nothing when there is no enemy unit to deal 4 to", () => {
    const game = makeGame({ p1: { base: [rex.id], hand: [vengeance.id] } }, defs);
    const [rexId] = namedIn(game, "p1", "base", rex.id);
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [rexId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", rex.id)).toHaveLength(1);
  });

  it("does not trigger when another unit dies", () => {
    const game = makeGame(
      {
        p1: { base: [rex.id, poro.id], hand: [vengeance.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [friendly!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[enemy!]!.damage).toBe(0);
  });
});
