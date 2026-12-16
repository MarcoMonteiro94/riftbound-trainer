import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "../lot-351/helpers";

const ball = free("The Ball");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro"); // Might 1: 2 damage kills it
const gust = free("Gust");
const defs = defsOf(ball, sergeant, poro, gust);

describe("The Ball: When you play or move this, choose one: draw 1, or deal 2 to enemy units here.", () => {
  it("draws 1 when the first mode is chosen on play", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id], hand: [ball.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const [anchor] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [anchor!]);
    game.play(ball.id, { location: { kind: "battlefield", id: game.state.battlefields[0]!.card } });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    game.decide(["0"]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("deals 2 to each enemy unit here when the second mode is chosen", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id], hand: [ball.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [anchor] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [anchor!]);
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.units.push(enemy!);
    });
    game.play(ball.id, { location: { kind: "battlefield", id: game.state.battlefields[0]!.card } });
    game.decide(["1"]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
  });
});
