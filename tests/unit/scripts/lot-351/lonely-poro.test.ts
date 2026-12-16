import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  spellDef,
  type Game,
} from "./helpers";

const lonely = free("Lonely Poro");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const kill = spellDef("kill-test", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
    { kind: "deal", target: { bound: "unit" }, amount: 5 },
  ],
});
const defs = defsOf(lonely, poro, sergeant, gust, kill);

function playAndKill(withAlly: boolean): Game {
  const game = makeGame(
    {
      p1: {
        hand: [lonely.id, kill.id],
        base: withAlly ? [sergeant.id] : [],
        mainDeck: Array<string>(4).fill(gust.id),
      },
    },
    defs,
  );
  setPool(game, 0);
  game.play(lonely.id);
  const [self] = namedIn(game, "p1", "base", lonely.id);
  game.play(kill.id);
  const decision = game.state.pendingDecision;
  if (decision !== null) game.decide([self!]);
  resolveAll(game);
  return game;
}

describe("Lonely Poro: [Deathknell] If I died alone, draw 1.", () => {
  it("is registered with the Deathknell keyword", () => {
    expect(CARD_SCRIPTS["Lonely Poro"]!.keywords).toMatchObject([
      {
        id: "deathknell",
        ability: {
          kind: "triggered",
          trigger: { event: "unitKilled", filter: { self: true } },
        },
      },
    ]);
  });

  it("draws 1 when it dies alone", () => {
    const game = playAndKill(false);
    expect(namedIn(game, "p1", "trash", lonely.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not draw when another friendly unit is at its location", () => {
    const game = playAndKill(true);
    expect(namedIn(game, "p1", "trash", lonely.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
