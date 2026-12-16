import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
} from "./helpers";

const call = def("Call to Glory");
const sergeant = free("Vanguard Sergeant");
const gear = free("Jagged Cutlass");
const defs = defsOf(call, sergeant, gear);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: ReturnType<typeof makeGame>, id: string) =>
  getMight(game.state, game.defs, id as never, providers);

describe("Call to Glory: [Reaction]. As you play this, you may spend a buff as an additional cost. If you do, ignore this spell's cost. Give a unit +3 Might this turn.", () => {
  it("is registered with printed Reaction timing, the optional buff cost and the Might bonus", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Call to Glory")).toBe(true);
    expect(call.keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Call to Glory"]!.additionalCosts).toEqual([
      {
        id: "buff",
        optional: true,
        cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
        paid: [{ ignore: { all: true } }],
      },
    ]);
  });

  it("spends a buff to ignore its cost and gives the chosen unit +3 Might", () => {
    const game = makeGame(
      { p1: { hand: [call.id, gear.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [buffed] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [item] = namedIn(game, "p1", "hand", gear.id);
    game.edit((draft) => {
      draft.cards[buffed!]!.counters = { buff: 1 };
      moveCard(draft, item!, { zone: "base", seat: "p1" });
    });
    game.play(call.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual([buffed!, enemy!].sort());
    expect(optionsOf(game)).not.toContain(item);
    game.decide([enemy!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[buffed!]!.counters).toBeUndefined();
    expect(mightOf(game, enemy!)).toBe(7);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("pays its cost when declined and rejects without a unit", () => {
    const declined = makeGame({ p1: { hand: [call.id], base: [sergeant.id] } }, defs);
    const [ally] = namedIn(declined, "p1", "base", sergeant.id);
    declined.edit((draft) => {
      draft.cards[ally!]!.counters = { buff: 1 };
      draft.runePools.p1.energy = 3;
    });
    declined.play(call.id);
    declined.decide(false);
    resolveAll(declined);
    expect(mightOf(declined, ally!)).toBe(8);
    expect(declined.state.cards[ally!]!.counters).toEqual({ buff: 1 });
    expect(declined.state.runePools.p1.energy).toBe(0);

    const noUnit = makeGame({ p1: { hand: [call.id] } }, defs);
    expect(rejectionOf(() => noUnit.play(call.id)).code).toBe("no_legal_targets");
  });
});
