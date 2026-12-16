import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  unitDef,
} from "./helpers";

const portal = free("Portable Portal");
const ally = unitDef("portal-ally", 2);
const defs = defsOf(portal, ally);

function playPortal(accept: boolean) {
  const game = makeGame({ p1: { hand: [portal.id], base: [ally.id] } }, defs);
  const [unit] = namedIn(game, "p1", "base", ally.id);
  placeAt(game, 0, "p1", [unit!]);
  game.edit((draft) => {
    draft.cards[unit!]!.exhausted = true;
  });
  setPool(game, 0, { body: 1 });
  game.play(portal.id, { location: { kind: "battlefield", id: game.state.battlefields[0]!.card } });
  driveWith(game, (decision) => (decision.kind === "yesNo" ? accept : [unit!]));
  resolveAll(game);
  return { game, unit: unit! };
}

describe("Portable Portal: When you play this, you may pay [body] to ready a unit here. Friendly units here have [Ganking].", () => {
  it("readies a unit here when the Power is paid", () => {
    const { game, unit } = playPortal(true);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
  });

  it("leaves the unit exhausted when declined", () => {
    const { game, unit } = playPortal(false);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
  });

  it("gives friendly units here Ganking", () => {
    const { game, unit } = playPortal(false);
    expect(hasKeyword(game.state, game.defs, unit, "ganking", DEFAULT_RULES.effectProviders)).toBe(
      true,
    );
  });
});
