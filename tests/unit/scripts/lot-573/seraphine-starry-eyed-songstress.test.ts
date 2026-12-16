import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  spellDef,
  unitDef,
} from "./helpers";

const seraphine = free("Seraphine - Starry-Eyed Songstress");
const singer = unitDef("seraphine-singer", 1);
const cheer = spellDef("seraphine-cheer", { kind: "draw", amount: 1 }, { energyCost: 2 });
const filler = free("Gust");
const defs = defsOf(seraphine, singer, cheer, filler);

function stage(singers: number) {
  const game = makeGame(
    {
      p1: {
        legend: seraphine.id,
        hand: [cheer.id],
        base: Array<string>(singers).fill(singer.id),
        mainDeck: Array<string>(4).fill(filler.id),
      },
    },
    defs,
  );
  setPool(game, 0);
  return game;
}

function cast(game: ReturnType<typeof stage>, accept: boolean) {
  game.play(cheer.id);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
}

describe("Seraphine - Starry-Eyed Songstress: as an additional cost to play a spell, exhaust me and three friendly units to reduce its cost by [2].", () => {
  it("casts a 2-Energy spell for free by exhausting her and three units", () => {
    const game = stage(3);
    cast(game, true);
    expect(namedIn(game, "p1", "trash", cheer.id)).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p1", "legendZone", seraphine.id)[0]!]!.exhausted).toBe(
      true,
    );
    for (const id of namedIn(game, "p1", "base", singer.id)) {
      expect(game.state.cards[id]!.exhausted).toBe(true);
    }
  });

  it("is not offered without three friendly units to exhaust", () => {
    const game = stage(2);
    expect(rejectionOf(() => game.play(cheer.id)).code).toBeDefined();
  });

  it("declining the discount leaves the full 2 Energy to pay, so it is rejected with an empty pool", () => {
    const game = stage(3);
    game.play(cheer.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    expect(() => game.decide(false)).toThrow();
  });
});
