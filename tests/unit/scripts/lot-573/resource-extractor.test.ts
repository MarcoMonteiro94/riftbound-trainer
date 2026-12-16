import { describe, expect, it } from "vitest";
import { defsOf, driveAuto, free, makeGame, namedIn, placeAt, unitDef } from "./helpers";
import { resolveAll, settle } from "../lot-317/helpers";

const extractor = free("Resource Extractor");
const holder = unitDef("re-holder", 2);
const gust = free("Gust");
const defs = defsOf(extractor, holder, gust);

function endOfTurn(controls: boolean) {
  const game = makeGame(
    {
      p1: { base: [holder.id, extractor.id], mainDeck: Array<string>(8).fill(gust.id) },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", holder.id);
  const [gear] = namedIn(game, "p1", "base", extractor.id);
  if (controls) placeAt(game, 0, "p1", [unit!]);
  game.edit((draft) => {
    draft.players.p1.base = draft.players.p1.base.filter((id) => id !== gear);
    draft.battlefields[0]!.gear = [gear!];
  });
  game.apply({ type: "endTurn", seat: "p1" });
  driveAuto(game);
  settle(game);
  resolveAll(game);
  return game;
}

const golds = (game: ReturnType<typeof endOfTurn>) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]!.token === true);

describe("Resource Extractor: at the end of your turn, if you control this battlefield, play a Gold gear token exhausted.", () => {
  it("plays an exhausted Gold token to the Base when you control the battlefield", () => {
    const game = endOfTurn(true);
    const found = golds(game);
    expect(found).toHaveLength(1);
    expect(game.state.cards[found[0]!]!.exhausted).toBe(true);
  });

  it("plays nothing without control of the battlefield", () => {
    expect(golds(endOfTurn(false))).toHaveLength(0);
  });
});
