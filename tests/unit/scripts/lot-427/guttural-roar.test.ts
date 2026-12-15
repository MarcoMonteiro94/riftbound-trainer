import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, opponentsTurn, rejectionOf, resolveAll } from "./helpers";

const roar = free("Guttural Roar");
const poro = free("Daring Poro");
const adamant = free("Vanguard Sergeant");
const defs = defsOf(roar, poro, adamant);
const providers = DEFAULT_RULES.effectProviders;

describe("Guttural Roar: [Action]. Give a unit +2 Might this turn. If it's [Empowered], give it +4 Might this turn instead.", () => {
  it("is registered as a bound-Empowered conditional pump", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Guttural Roar")).toBe(true);
    expect(CARD_SCRIPTS["Guttural Roar"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, bind: "unit" },
        {
          kind: "if",
          condition: { kind: "boundEmpowered", bound: "unit" },
          then: { kind: "giveMight", amount: 4 },
          else: { kind: "giveMight", amount: 2 },
        },
      ],
    });
  });

  it("gives +2 Might to a unit that is not Empowered", () => {
    const game = makeGame({ p1: { hand: [roar.id], base: [poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.play(roar.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(4);
  });

  it("gives +4 Might instead when the chosen unit is Empowered", () => {
    const game = makeGame({ p1: { hand: [roar.id], base: [poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
    });
    game.play(roar.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(6);
  });

  it("checks Empowered on the chosen unit and can choose an enemy unit", () => {
    const game = makeGame({ p1: { hand: [roar.id] }, p2: { base: [poro.id, adamant.id] } }, defs);
    const [small] = namedIn(game, "p2", "base", poro.id);
    const [big] = namedIn(game, "p2", "base", adamant.id);
    game.edit((draft) => {
      draft.cards[big!]!.empowered = true;
    });
    game.play(roar.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [big!, small!].sort(),
    );
    game.decide([big!]);
    resolveAll(game);
    expect(getMight(game.state, game.defs, big!, providers)).toBe(8);
    expect(getMight(game.state, game.defs, small!, providers)).toBe(2);
  });

  it("cannot be played without a unit and is an Action", () => {
    const empty = makeGame({ p1: { hand: [roar.id] } }, defs);
    expect(rejectionOf(() => empty.play(roar.id)).code).toBe("no_legal_targets");

    const timed = makeGame({ p1: { hand: [roar.id], base: [poro.id] } }, defs);
    opponentsTurn(timed);
    expect(rejectionOf(() => timed.play(roar.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});
