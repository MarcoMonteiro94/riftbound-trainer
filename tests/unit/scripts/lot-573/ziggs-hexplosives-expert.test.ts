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
} from "./helpers";

const ziggs = free("Ziggs - Hexplosives Expert");
const defs = defsOf(ziggs);

const activate = (game: ReturnType<typeof makeGame>, id: string) =>
  game.apply({ type: "activateAbility", seat: "p1", sourceId: id, abilityId: "playBomb" });

describe("Ziggs - Hexplosives Expert: [1][A], [E]: play a Bomb gear token to a battlefield.", () => {
  it("pays, exhausts Ziggs and plays a Bomb token at the chosen battlefield", () => {
    const game = makeGame({ p1: { base: [ziggs.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ziggs.id);
    setPool(game, 1, { fury: 1 });
    activate(game, unit!);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [game.state.battlefields[1]!.card];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    const gear = game.state.battlefields[1]!.gear;
    expect(gear).toHaveLength(1);
    expect(game.defs[game.state.cards[gear[0]!]!.defId]!.name).toBe("Bomb");
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("cannot be activated without the energy", () => {
    const game = makeGame({ p1: { base: [ziggs.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ziggs.id);
    setPool(game, 0, { fury: 1 });
    expect(rejectionOf(() => activate(game, unit!)).code).toBeDefined();
  });
});
