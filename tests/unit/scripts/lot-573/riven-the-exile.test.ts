import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, unitDef } from "./helpers";

const riven = free("Riven - The Exile");
const caress = free("Last Caress");
const walker = unitDef("riven-walker", 2);
const defs = defsOf(riven, caress, walker);

/** Plays a walker to battlefield 1 (through Last Caress) and returns its instance. */
function playTo(options: { controlled: boolean; withRiven: boolean }) {
  const game = makeGame(
    {
      p1: {
        hand: [caress.id, walker.id],
        base: [...(options.withRiven ? [riven.id] : []), walker.id],
      },
    },
    defs,
  );
  const target = game.state.battlefields[1]!.card;
  // Control follows presence: a friendly unit already there makes the battlefield ours.
  const [holder] = namedIn(game, "p1", "base", walker.id);
  if (options.controlled) placeAt(game, 1, "p1", [holder!]);
  const before = new Set(game.state.battlefields[1]!.units);
  game.play(caress.id);
  resolveAll(game);
  game.play(walker.id, { location: { kind: "battlefield", id: target } });
  resolveAll(game);
  const unit = game.state.battlefields[1]!.units.find((id) => !before.has(id));
  return game.state.cards[unit!]!;
}

describe("Riven - The Exile: units you play to battlefields you control enter ready.", () => {
  it("enters ready at a battlefield you control", () => {
    expect(playTo({ controlled: true, withRiven: true }).exhausted).toBe(false);
  });

  it("enters exhausted at a battlefield you do not control", () => {
    expect(playTo({ controlled: false, withRiven: true }).exhausted).toBe(true);
  });

  it("enters exhausted at a controlled battlefield without Riven", () => {
    expect(playTo({ controlled: true, withRiven: false }).exhausted).toBe(true);
  });
});
