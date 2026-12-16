import { describe, expect, it } from "vitest";
import { legalIntents, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  toTrash,
  type Game,
} from "./helpers";

const kharox = def("Kharox");
const poro = def("Daring Poro");
const gust = def("Gust");
const defs = defsOf(kharox, poro, gust);

function stage(accept: boolean, withUnitInTrash = true): Game {
  const game = makeGame(
    {
      p1: { hand: [kharox.id] },
      p2: {
        hand: withUnitInTrash ? [poro.id] : [],
        mainDeck: Array<string>(4).fill(gust.id),
      },
    },
    defs,
  );
  if (withUnitInTrash) {
    const [poroId] = namedIn(game, "p2", "hand", poro.id) as [CardInstanceId];
    toTrash(game, poroId, "p2");
  }
  setPool(game, 6);
  game.play(kharox.id);
  resolveAll(game);
  const [kharoxId] = namedIn(game, "p1", "base", kharox.id) as [CardInstanceId];
  setPool(game, 6, { chaos: 2 }, "p1");
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === kharoxId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  game.apply(intent!);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [options[0]!];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Kharox: [Empower] [6][Chaos][Chaos]; when Empowered, an opponent Burns 3 and you may play a unit from their trash ignoring its cost.", () => {
  it("is registered with the Empower cost and the Empowered trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kharox")).toBe(true);
    expect(CARD_SCRIPTS["Kharox"]!.keywords).toEqual([
      { id: "empower", value: { energy: 6, power: ["chaos", "chaos"] } },
    ]);
    expect(CARD_SCRIPTS["Kharox"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
    });
  });

  it("burns 3 and, when accepted, plays the chosen unit from the opponent's trash ignoring its cost", () => {
    const game = stage(true);
    expect(game.state.cards[namedIn(game, "p1", "base", kharox.id)[0]!]!.empowered).toBe(true);
    expect(game.state.players.p2.mainDeck).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(3);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(0);
    const [played] = namedIn(game, "p1", "base", poro.id);
    expect(played).toBeDefined();
    expect(game.state.cards[played!]!.controller).toBe("p1");
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("still burns 3 when you decline the may", () => {
    const game = stage(false);
    expect(game.state.players.p2.mainDeck).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(3);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });

  it("does nothing further when the opponent's trash has no unit", () => {
    const game = stage(true, false);
    expect(game.state.players.p2.mainDeck).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(3);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });
});
