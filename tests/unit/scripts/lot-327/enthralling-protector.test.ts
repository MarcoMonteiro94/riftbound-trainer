import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const protector = free("Enthralling Protector");
const defs = defsOf(protector);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, unit: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: unit,
    abilityId: "spendXpBuffSelf",
  });
}

describe("Enthralling Protector: [Hunt]. Spend 2 XP: [Buff] me.", () => {
  it("is registered with Hunt and the spend-XP buff ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Enthralling Protector")).toBe(true);
    expect(CARD_SCRIPTS["Enthralling Protector"]!.keywords).toEqual([{ id: "hunt" }]);
    expect(CARD_SCRIPTS["Enthralling Protector"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { spendXp: 2 },
      effect: { kind: "buff", target: "self" },
    });
  });

  it("spends 2 XP to Buff itself", () => {
    const game = makeGame({ p1: { base: [protector.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", protector.id);
    expect(
      keywordsOf(game.state, game.defs, unit!, providers).some(({ id }) => id === "hunt"),
    ).toBe(true);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    activate(game, unit!);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("rejects with fewer than 2 XP", () => {
    const game = makeGame({ p1: { base: [protector.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", protector.id);
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
    expect(game.state.cards[unit!]!.counters).toBeUndefined();
  });

  it("Hunt gains 1 XP when it conquers", () => {
    const game = makeGame({ p1: { base: [protector.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", protector.id);
    conquerWith(game, [unit!]);
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });
});
