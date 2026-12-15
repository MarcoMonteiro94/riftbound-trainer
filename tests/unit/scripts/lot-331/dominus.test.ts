import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const dominus = free("Dominus");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(dominus, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe('Dominus: This turn, double a unit\'s Might and give it "{A}{A}: Ready me."', () => {
  it("is registered with the double and the granted activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dominus")).toBe(true);
    expect(CARD_SCRIPTS["Dominus"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, bind: "unit" },
        { kind: "double", attribute: "might", target: { bound: "unit" }, duration: "thisTurn" },
        {
          kind: "createDelayed",
          delayed: {
            ability: {
              kind: "passive",
              effects: [
                {
                  affects: { bound: "unit" },
                  op: {
                    kind: "grantAbility",
                    ability: {
                      kind: "activated",
                      cost: { power: ["A", "A"] },
                      effect: { kind: "ready", target: "self" },
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    });
  });

  it("doubles the chosen unit's Might this turn and grants it the ready ability", () => {
    const game = makeGame({ p1: { hand: [dominus.id], base: [sergeant.id, poro.id] } }, defs);
    const [chosen] = namedIn(game, "p1", "base", sergeant.id);
    const [other] = namedIn(game, "p1", "base", poro.id);
    expect(mightOf(game, chosen!)).toBe(4);
    game.play(dominus.id);
    game.edit((draft) => void (draft.cards[chosen!]!.exhausted = true));
    game.decide([chosen!]);
    resolveAll(game);
    expect(mightOf(game, chosen!)).toBe(8);
    expect(mightOf(game, other!)).toBe(2);

    game.edit((draft) => void (draft.runePools.p1.universal = 2));
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === chosen &&
        candidate.abilityId.includes("readyMe"),
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    resolveAll(game);
    expect(game.state.cards[chosen!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [dominus.id] } }, defs);
    expect(rejectionOf(() => game.play(dominus.id)).code).toBe("no_legal_targets");
  });
});
