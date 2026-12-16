import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  settle,
} from "./helpers";

const tricksy = free("Tricksy Tentacles");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(tricksy, poro, sergeant, gust);

describe("Tricksy Tentacles: Move any number of enemy units with total Might 8 or less to a single location.", () => {
  it("is registered with the anyNumber Might-8 choice and a chosen Move", () => {
    expect(CARD_SCRIPTS["Tricksy Tentacles"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: "anyNumber",
          maxTotalMight: 8,
        },
        { kind: "move", to: "chosen" },
      ],
    });
  });

  it("moves the chosen enemy units to one chosen location", () => {
    const game = makeGame(
      { p1: { hand: [tricksy.id], base: [sergeant.id] }, p2: { base: [poro.id, sergeant.id] } },
      defs,
    );
    const [own] = namedIn(game, "p1", "base", sergeant.id);
    const [a] = namedIn(game, "p2", "base", poro.id);
    const [b] = namedIn(game, "p2", "base", sergeant.id);
    game.play(tricksy.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 2, totalMight: { max: 8, mights: [2, 4] } },
    });
    expect([...optionsOf(game)]).not.toContain(own);
    expect([...optionsOf(game)].sort()).toEqual([a, b].sort());
    game.decide([a!, b!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
    game.decide(field(game, 0).card);
    resolveAll(game);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([a, b]));
  });

  it("rejects a choice over 8 total Might and accepts choosing none", () => {
    const over = makeGame(
      {
        p1: { hand: [tricksy.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    const three = namedIn(over, "p2", "base", sergeant.id);
    over.play(tricksy.id);
    expect(rejectionOf(() => over.decide([three[0]!, three[1]!, three[2]!])).code).toBe(
      "invalid_intent",
    );

    const none = makeGame({ p1: { hand: [tricksy.id] }, p2: { base: [poro.id] } }, defs);
    const [enemy] = namedIn(none, "p2", "base", poro.id);
    none.play(tricksy.id);
    none.decide([]);
    resolveAll(none);
    expect(none.state.players.p2.base).toContain(enemy);
  });
});
