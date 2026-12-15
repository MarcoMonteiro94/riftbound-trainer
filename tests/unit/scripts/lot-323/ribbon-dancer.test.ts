import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const dancer = free("Ribbon Dancer");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(dancer, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function moveToBattlefield(game: Game, unit: string, index: 0 | 1 = 0) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit as never],
    destination: { kind: "battlefield", id: field(game, index).card },
  });
  if (game.state.pendingDecision !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  }
}

describe("Ribbon Dancer: When I move to a battlefield, give another friendly unit +1 :rb_might: this turn.", () => {
  it("is registered with the move-to-battlefield trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ribbon Dancer")).toBe(true);
    expect(CARD_SCRIPTS["Ribbon Dancer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "other",
          },
          { kind: "giveMight", target: { bound: "other" }, amount: 1, duration: "thisTurn" },
        ],
      },
    });
  });

  it("offers another friendly unit but not herself nor an enemy, and gives +1 Might this turn", () => {
    const game = makeGame(
      {
        p1: { base: [dancer.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [dancerId] = namedIn(game, "p1", "base", dancer.id);
    const [ally, otherAlly] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    moveToBattlefield(game, dancerId!);
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ally!, otherAlly!].sort());
    expect(options).not.toContain(dancerId);
    expect(options).not.toContain(enemy);
    game.decide([ally!]);
    resolveAll(game);
    expect(mightOf(game, ally!)).toBe(5);
    expect(mightOf(game, otherAlly!)).toBe(4);
    expect(mightOf(game, dancerId!)).toBe(3);
  });

  it("does not trigger when moving to the base", () => {
    const game = makeGame({ p1: { base: [dancer.id, sergeant.id] } }, defs);
    const [dancerId] = namedIn(game, "p1", "base", dancer.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== dancerId);
      draft.battlefields[0]!.units.push(dancerId!);
      draft.battlefields[0]!.controller = "p1";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [dancerId!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOf(game, ally!)).toBe(4);
  });

  it("moves without a choice when there is no other friendly unit", () => {
    const game = makeGame({ p1: { base: [dancer.id] } }, defs);
    const [dancerId] = namedIn(game, "p1", "base", dancer.id);
    moveToBattlefield(game, dancerId!);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.battlefields[0]!.units).toContain(dancerId);
  });
});
