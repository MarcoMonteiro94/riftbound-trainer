import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settleWith,
  setPool,
} from "../lot-351/helpers";

const strikes = free("Ntofo Strikes");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro"); // Might 1
const defs = defsOf(strikes, sergeant, poro);

describe("Ntofo Strikes: give a friendly unit [Shield 2] this turn, then deal damage equal to its [Shield] to an enemy unit.", () => {
  it("deals 2 to the chosen enemy unit", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id], hand: [strikes.id] }, p2: { base: [poro.id] } },
      defs,
    );
    setPool(game, 0, { body: 2, calm: 2 });
    game.play(strikes.id);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", strikes.id)).toHaveLength(1);
  });
});
