import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DANGEROUS_DUO } from "@/lib/sim/scripts/cards/dangerous-duo";
import { baseOf, cast, defsOf, free, makeGame, optionsOf, resolveAll, settle } from "./helpers";

const duo = free("Dangerous Duo");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(duo, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Dangerous Duo: [Legion] — When you play me, give a unit +2 Might this turn.", () => {
  it("is registered with the Legion dependent ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dangerous Duo")).toBe(true);
    expect(DANGEROUS_DUO.keywords?.map((keyword) => keyword.id)).toEqual(["legion"]);
  });

  it("does not trigger when it is the first card played this turn", () => {
    const game = makeGame({ p1: { hand: [duo.id], base: [sergeant.id] } }, defs);
    const unit = baseOf(game, "p1")[0]!;
    cast(game, duo.id);
    expect(game.state.pendingDecision).toBeNull();
    expect(getMight(game.state, game.defs, unit, providers)).toBe(4);
  });

  it("triggers after another card was played, offers any unit, and gives +2 Might this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [sergeant.id, duo.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const enemy = baseOf(game, "p2")[0]!;
    cast(game, sergeant.id);
    const first = baseOf(game, "p1")[0]!;
    game.play(duo.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const duoUnit = Object.values(game.state.cards).find((card) => card.defId === duo.id)!;
    expect([...optionsOf(game)].sort()).toEqual([first, duoUnit.id, enemy].sort());
    game.decide([first]);
    resolveAll(game);
    expect(getMight(game.state, game.defs, first, providers)).toBe(6);
    expect(getMight(game.state, game.defs, enemy, providers)).toBe(2);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(getMight(game.state, game.defs, first, providers)).toBe(4);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [sergeant.id, duo.id] }, p2: { base: [poro.id] } }, defs);
      cast(game, sergeant.id);
      const first = baseOf(game, "p1")[0]!;
      game.play(duo.id);
      settle(game);
      game.decide([first]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
