import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  unitDef,
} from "./helpers";

const mord = free("Mordekaiser - Iron Revenant");
const fallen = unitDef("mord-fallen", 2);
const defs = defsOf(mord, fallen);

const activate = (game: ReturnType<typeof makeGame>, id: string) =>
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id,
    abilityId: "banishFromTrashAddPower",
  });

describe("Mordekaiser - Iron Revenant: [Reaction] banish a unit or gear from your trash, [E]: [Add] [A] for units or gear.", () => {
  it("banishes the trash unit, exhausts Mordekaiser and adds one Power", () => {
    const game = makeGame({ p1: { base: [mord.id, fallen.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", mord.id);
    const [dead] = namedIn(game, "p1", "base", fallen.id);
    game.edit((draft) => {
      draft.players.p1.base = [source!];
      draft.players.p1.trash = [dead!];
    });
    activate(game, source!);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [dead!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.players.p1.trash).toHaveLength(0);
    expect(game.state.players.p1.banishment).toHaveLength(1);
    expect(game.state.cards[source!]!.exhausted).toBe(true);
    // The Power is restricted to units and gear, so it sits apart from the free pool.
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(game.state.runePools.p1.restricted).toEqual([
      { only: "unitsOrGear", energy: 0, power: {}, universal: 1 },
    ]);
  });

  it("cannot be activated with an empty trash", () => {
    const game = makeGame({ p1: { base: [mord.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", mord.id);
    expect(rejectionOf(() => activate(game, source!)).code).toBeDefined();
  });
});
