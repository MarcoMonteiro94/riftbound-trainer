import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const grayback = free("Escaped Grayback");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(grayback, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function empower(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "kw:empower:0",
  });
}

describe("Escaped Grayback: [Empower] — Kill a friendly unit. [Empowered][>] I have +2 Might.", () => {
  it("is registered with the kill cost and the Empowered +2 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Escaped Grayback")).toBe(true);
    expect(CARD_SCRIPTS["Escaped Grayback"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { kill: { filter: { type: "unit", controller: "friendly" } } },
    });
    expect(CARD_SCRIPTS["Escaped Grayback"]!.keywords?.[1]).toMatchObject({
      id: "empowered",
      ability: {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "modifyMight", amount: 2 } }],
      },
    });
  });

  it("kills a friendly unit as its cost and gains +2 Might", () => {
    const game = makeGame(
      {
        p1: { base: [grayback.id, poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", grayback.id);
    const [victim] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(mightOf(game, unit!)).toBe(3);
    empower(game, unit!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect(options).toContain(victim);
    expect(options).not.toContain(enemy);
    game.decide([victim!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(mightOf(game, unit!)).toBe(5);
  });

  it("cannot be Empowered again once Empowered", () => {
    const game = makeGame({ p1: { base: [grayback.id, poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", grayback.id);
    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
    });
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("condition_not_met");
  });
});
