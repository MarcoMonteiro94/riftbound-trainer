import { describe, expect, it } from "vitest";
import { conquerWith, defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

const zeebles = free("Sneaky Zeebles");
const defs = defsOf(zeebles);

describe("Sneaky Zeebles: When I conquer, add [rainbow].", () => {
  it("adds one Power of any domain to the pool when it conquers", () => {
    const game = makeGame({ p1: { base: [zeebles.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", zeebles.id);
    const before = game.state.runePools.p1.universal;
    conquerWith(game, [id!]);
    driveWith(game, () => true);
    resolveAll(game);
    expect(game.state.runePools.p1.universal).toBe(before + 1);
  });
});
