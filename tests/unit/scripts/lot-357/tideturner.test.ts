import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
} from "../lot-315/helpers";

const tideturner = free("Tideturner");
const poro = free("Daring Poro");
const defs = defsOf(tideturner, poro);

function staged() {
  const game = makeGame({ p1: { base: [poro.id], hand: [tideturner.id] } }, defs);
  const [poroId] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [poroId!]);
  game.play(tideturner.id);
  const [tideturnerId] = namedIn(game, "p1", "base", tideturner.id);
  return { game, tideturnerId: tideturnerId!, poroId: poroId! };
}

describe("Tideturner: [Hidden]. When you play me, you may choose a friendly unit. Move me to its location and it to my original location.", () => {
  it("is registered with Hidden and the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Tideturner")).toBe(true);
    expect(CARD_SCRIPTS["Tideturner"]!.keywords?.map(({ id }) => id)).toEqual(["hidden"]);
    expect(CARD_SCRIPTS["Tideturner"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("offers up to one friendly unit and swaps locations when one is chosen", () => {
    const { game, tideturnerId, poroId } = staged();
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 1 },
    });
    expect([...optionsOf(game)].sort()).toEqual([tideturnerId, poroId].sort());
    game.decide([poroId]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([tideturnerId]);
    expect(game.state.players.p1.base).toContain(poroId);
    expect(game.state.players.p1.base).not.toContain(tideturnerId);
  });

  it("does nothing when the optional choice is declined", () => {
    const { game, tideturnerId, poroId } = staged();
    game.decide([]);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(tideturnerId);
    expect(game.state.battlefields[0]!.units).toEqual([poroId]);
  });

  it("does nothing when Tideturner chooses itself (same location)", () => {
    const { game, tideturnerId, poroId } = staged();
    game.decide([tideturnerId]);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(tideturnerId);
    expect(game.state.battlefields[0]!.units).toEqual([poroId]);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game, poroId } = staged();
      game.decide([poroId]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
