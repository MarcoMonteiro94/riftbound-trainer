import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  handToTrash,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const spell = free("Dragon Form");
const poro = free("Daring Poro");
const strength = free("Feral Strength");
const defs = defsOf(spell, poro, strength);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function castDragonForm(game: Game, target: string) {
  game.play(spell.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  game.decide([target]);
  resolveAll(game);
}

describe("Dragon Form: Choose a unit. Its base Might becomes 5 this turn. [Flow] [3].", () => {
  it("is registered with Flow and the delayed base-Might passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dragon Form")).toBe(true);
    expect(CARD_SCRIPTS["Dragon Form"]!.keywords).toEqual([{ id: "flow", value: { energy: 3 } }]);
    expect(CARD_SCRIPTS["Dragon Form"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              kind: "passive",
              effects: [
                {
                  affects: { bound: "unit" },
                  op: { kind: "setBaseMight", value: 5 },
                },
              ],
            },
          },
        },
      ],
    });
  });

  it("sets base Might to 5 and keeps Might bonuses on top", () => {
    const game = makeGame(
      { p1: { hand: [spell.id, strength.id], base: [poro.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    expect(mightOf(game, enemy!)).toBe(2);

    game.play(strength.id);
    if (game.state.pendingDecision !== null) game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(4);

    castDragonForm(game, enemy!);
    expect(mightOf(game, enemy!)).toBe(7);
    expect(mightOf(game, friendly!)).toBe(2);
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost and is banished", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [poro.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", spell.id);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(5);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
  });
});
