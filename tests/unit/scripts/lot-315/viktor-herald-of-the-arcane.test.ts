import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const viktor = def("Viktor - Herald of the Arcane");
const sergeant = def("Vanguard Sergeant");
const defs = { ...TOKEN_DEFINITIONS, ...defsOf(viktor, sergeant) };
const providers = DEFAULT_RULES.effectProviders;

const legendOf = (game: Game) => namedIn(game, "p1", "legendZone", viktor.id)[0]!;
const recruitsOf = (game: Game) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]?.defId === "token:Recruit");

describe("Viktor - Herald of the Arcane: :rb_energy_1:, :rb_exhaust:: Play a 1 :rb_might: Recruit unit token.", () => {
  it("is registered with the activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Viktor - Herald of the Arcane")).toBe(true);
    expect(CARD_SCRIPTS["Viktor - Herald of the Arcane"]!.abilities).toHaveLength(1);
  });

  it("pays 1 Energy, exhausts itself and plays a 1 Might Recruit token", () => {
    const game = makeGame({ p1: { legend: viktor.id } }, defs);
    const legend = legendOf(game);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: legend, abilityId: "playRecruit" });
    game.passBoth();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    const [recruit] = recruitsOf(game);
    expect(recruit).toBeDefined();
    expect(game.state.cards[recruit!]).toMatchObject({ defId: "token:Recruit", token: true });
    expect(getMight(game.state, game.defs, recruit!, providers)).toBe(1);
  });

  it("rejects a second activation while exhausted, and an activation without Energy", () => {
    const game = makeGame({ p1: { legend: viktor.id } }, defs);
    const legend = legendOf(game);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "playRecruit",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: legend, abilityId: "playRecruit" });
    game.passBoth();
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "playRecruit",
        }),
      ).code,
    ).toBe("card_exhausted");
    expect(recruitsOf(game)).toHaveLength(1);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { legend: viktor.id } }, defs);
      const legend = legendOf(game);
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
      });
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: legend,
        abilityId: "playRecruit",
      });
      game.passBoth();
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
