import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveAuto,
  driveWith,
  placeAt,
  resolveAll,
  free,
  makeGame,
  namedIn,
  unitDef,
} from "./helpers";
import { mightOf } from "../lot-336/helpers";

const herd = free("Elnuk Herd");
const ally = unitDef("herd-ally", 2);
const defs = defsOf(herd, ally);

describe("Elnuk Herd: When you play me, give a friendly unit +3 [Might] this turn. If I was played from facedown, recycle me. [Hidden]", () => {
  it("played from hand it buffs the chosen unit and stays", () => {
    const game = makeGame({ p1: { hand: [herd.id], base: [ally.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", ally.id);
    game.play(herd.id);
    driveWith(game, (decision) => [target!]);
    expect(mightOf(game, target!)).toBe(5);
    expect(namedIn(game, "p1", "base", herd.id)).toHaveLength(1);
  });

  it("played from facedown it buffs the unit and recycles itself", () => {
    const filler = unitDef("herd-filler", 1);
    const game = makeGame(
      {
        p1: { hand: [herd.id], base: [ally.id], mainDeck: Array<string>(6).fill(filler.id) },
        p2: { mainDeck: Array<string>(6).fill(filler.id) },
      },
      defsOf(herd, ally, filler),
    );
    const [target] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p1", [target!]);
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: game.state.players.p1.hand[0]!,
      battlefieldId: game.state.battlefields[0]!.card,
    });
    game.apply({ type: "endTurn", seat: "p1" } as never);
    driveAuto(game);
    game.apply({ type: "endTurn", seat: "p2" } as never);
    driveAuto(game);
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: game.state.battlefields[0]!.facedown!,
    } as never);
    driveWith(game, () => [target!]);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(5);
    expect(namedIn(game, "p1", "base", herd.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", herd.id)).toHaveLength(0);
  });
});
