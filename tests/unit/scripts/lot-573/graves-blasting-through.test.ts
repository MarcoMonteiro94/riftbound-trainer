import { describe, expect, it } from "vitest";
import {
  attack,
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";

const graves = free("Graves - Blasting Through");
const foe = unitDef("graves-foe", 7);
const bystander = unitDef("graves-bystander", 7);
const defs = defsOf(graves, foe, bystander);

describe("Graves - Blasting Through: when I attack or defend, deal damage equal to my Might to each enemy unit here. I deal no combat damage.", () => {
  it("damages every enemy unit at the battlefield by his Might, and takes no combat damage dealt", () => {
    const game = makeGame(
      { p1: { base: [graves.id] }, p2: { base: [foe.id, bystander.id] } },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", graves.id);
    const [enemy] = namedIn(game, "p2", "base", foe.id);
    const [other] = namedIn(game, "p2", "base", bystander.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [id!]);
    driveAuto(game);
    resolveAll(game);
    const might = defs[graves.id]!.might ?? 0;
    expect(might).toBeGreaterThan(0);
    expect(game.state.cards[enemy!]!.damage).toBe(might);
    expect(game.state.cards[other!]!.damage).toBe(0);
  });
});
