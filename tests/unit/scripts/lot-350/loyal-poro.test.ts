import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, dummy, free, makeGame, namedIn, placeAt, spellDef } from "./helpers";

const poro = free("Loyal Poro");
const ally = dummy("poro-ally", 2);
const enemy = dummy("poro-enemy", 2);
const gust = free("Gust");
const killSpell = spellDef("kill-one", "Kill One");
const killScript = {
  name: "Kill One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
const defs = defsOf(poro, ally, enemy, gust, killSpell);

function killCard(game: ReturnType<typeof makeGame>, target: CardInstanceId) {
  game.play(killSpell.id);
  if (game.state.pendingDecision !== null) game.decide([target]);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [options.includes(target) ? target : options[0]!];
    }
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Loyal Poro: [Deathknell] If I didn't die alone, draw 1.", () => {
  it("is registered as a Deathknell trigger checking for another friendly unit here", () => {
    expect(CARD_SCRIPTS["Loyal Poro"]!.keywords).toMatchObject([{ id: "deathknell" }]);
    const deathknell = CARD_SCRIPTS["Loyal Poro"]!.keywords![0]!.ability!;
    expect(deathknell).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { self: true },
        condition: {
          kind: "countAtLocation",
          filter: { type: "unit", controller: "friendly", not: { self: true } },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when another friendly unit was with it at its location", () => {
    const game = makeGame(
      {
        p1: {
          hand: [killSpell.id],
          base: [poro.id, ally.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      [killScript],
    );
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    killCard(game, poroId!);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("draws nothing when it dies alone, with a friendly unit elsewhere, or with only an enemy here", () => {
    const alone = makeGame(
      {
        p1: {
          hand: [killSpell.id],
          base: [poro.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      [killScript],
    );
    const [poroAlone] = namedIn(alone, "p1", "base", poro.id);
    killCard(alone, poroAlone!);
    expect(namedIn(alone, "p1", "hand", gust.id)).toHaveLength(0);

    const elsewhere = makeGame(
      {
        p1: {
          hand: [killSpell.id],
          base: [poro.id, ally.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      [killScript],
    );
    const [poroId] = namedIn(elsewhere, "p1", "base", poro.id);
    const [allyId] = namedIn(elsewhere, "p1", "base", ally.id);
    placeAt(elsewhere, 0, "p1", [allyId!]);
    killCard(elsewhere, poroId!);
    expect(namedIn(elsewhere, "p1", "hand", gust.id)).toHaveLength(0);

    const withEnemy = makeGame(
      {
        p1: {
          hand: [killSpell.id],
          base: [poro.id],
          mainDeck: [gust.id, gust.id],
        },
        p2: { base: [enemy.id] },
      },
      defs,
      [killScript],
    );
    const [poroVsEnemy] = namedIn(withEnemy, "p1", "base", poro.id);
    killCard(withEnemy, poroVsEnemy!);
    expect(namedIn(withEnemy, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
