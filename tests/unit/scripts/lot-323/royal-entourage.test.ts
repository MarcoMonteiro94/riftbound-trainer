import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const entourage = free("Royal Entourage");
const legendA = free("Irelia - Blade Dancer");
const legendB = free("Sivir - Battle Mistress");
const unit = free("Vanguard Sergeant");
const defs = defsOf(entourage, legendA, legendB, unit);

function playEntourage(game: Game, mode: 0 | 1, legend: string) {
  game.play(entourage.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
  game.decide([String(mode)]);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  const options = game.state.pendingDecision!.options as readonly string[];
  game.decide([legend]);
  resolveAll(game);
  return options;
}

describe("Royal Entourage: When you play me, ready or exhaust a legend.", () => {
  it("is registered with the choose-one ready/exhaust effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Royal Entourage")).toBe(true);
    expect(CARD_SCRIPTS["Royal Entourage"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "chooseMode", count: 1 },
    });
  });

  it("mode ready readies a chosen legend; modes offer legends, not units", () => {
    const game = makeGame(
      {
        p1: { hand: [entourage.id], base: [unit.id], legend: legendA.id },
        p2: { legend: legendB.id },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "legendZone", legendA.id);
    const [theirs] = namedIn(game, "p2", "legendZone", legendB.id);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[mine!]!.exhausted = true;
    });
    const options = playEntourage(game, 0, mine!);
    expect([...options].sort()).toEqual([mine!, theirs!].sort());
    expect(options).not.toContain(unitId);
    expect(game.state.cards[mine!]!.exhausted).toBe(false);
  });

  it("mode exhaust exhausts a chosen legend, including an opponent's", () => {
    const game = makeGame(
      {
        p1: { hand: [entourage.id], legend: legendA.id },
        p2: { legend: legendB.id },
      },
      defs,
    );
    const [theirs] = namedIn(game, "p2", "legendZone", legendB.id);
    playEntourage(game, 1, theirs!);
    expect(game.state.cards[theirs!]!.exhausted).toBe(true);
  });

  it("has no legal legend to choose when there is none", () => {
    const game = makeGame({ p1: { hand: [entourage.id] } }, defs);
    game.play(entourage.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["0"]);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", entourage.id)).toHaveLength(1);
  });
});
