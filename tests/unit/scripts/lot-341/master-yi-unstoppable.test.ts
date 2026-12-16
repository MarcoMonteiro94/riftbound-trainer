import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, prospectiveCost, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const masterYi = def("Master Yi - Unstoppable");
const poro = free("Daring Poro");
const enemyTargetSpell: CardDefinition = {
  id: "enemy-target-spell",
  name: "Enemy Target Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "exhaust", target: { bound: "target" } },
    ],
  },
};
const enemyTargetScript = {
  name: "Enemy Target Spell",
  abilities: [],
  effect: enemyTargetSpell.effect,
};
const defs = defsOf(masterYi, poro, enemyTargetSpell);

const handId = (game: Game) =>
  game.state.players.p1.hand.find((id) => game.state.cards[id]!.defId === masterYi.id)!;

describe("Master Yi - Unstoppable: [Level] cost reductions and Level 16 shroud.", () => {
  it("is registered with Level 3, 6, 11 cost reductions and Level 16 untargetable", () => {
    expect(CARD_SCRIPTS["Master Yi - Unstoppable"]!.keywords).toHaveLength(4);
    expect(
      CARD_SCRIPTS["Master Yi - Unstoppable"]!.keywords!.map((keyword) => keyword.value),
    ).toEqual([3, 6, 11, 16]);
  });

  it("costs 12+3 at 0 XP, 10+2 at 3 XP, 8+1 at 6 XP and 6+0 at 11 XP", () => {
    const costAt = (xp: number) => {
      const game = makeGame({ p1: { hand: [masterYi.id] } }, defs);
      game.edit((draft) => void (draft.players.p1.xp = xp));
      const id = handId(game);
      return prospectiveCost(
        game.state,
        "p1",
        id,
        game.defs[masterYi.id]!,
        game.defs,
        DEFAULT_RULES,
      );
    };
    expect(costAt(0)).toMatchObject({ energy: 12, power: ["calm", "calm", "calm"] });
    expect(costAt(3)).toMatchObject({ energy: 10, power: ["calm", "calm"] });
    expect(costAt(5)).toMatchObject({ energy: 10, power: ["calm", "calm"] });
    expect(costAt(6)).toMatchObject({ energy: 8, power: ["calm"] });
    expect(costAt(10)).toMatchObject({ energy: 8, power: ["calm"] });
    expect(costAt(11)).toMatchObject({ energy: 6, power: [] });
    expect(costAt(16)).toMatchObject({ energy: 6, power: [] });
  });

  it("pays the discounted cost and rejects when the pool cannot pay it", () => {
    const level6 = makeGame({ p1: { hand: [masterYi.id] } }, defs);
    level6.edit((draft) => void (draft.players.p1.xp = 6));
    setPool(level6, 8, { calm: 1 });
    level6.play(masterYi.id);
    resolveAll(level6);
    expect(level6.state.runePools.p1.energy).toBe(0);
    expect(level6.state.runePools.p1.power.calm ?? 0).toBe(0);
    expect(namedIn(level6, "p1", "base", masterYi.id)).toHaveLength(1);

    const short = makeGame({ p1: { hand: [masterYi.id] } }, defs);
    short.edit((draft) => void (draft.players.p1.xp = 3));
    setPool(short, 9, { calm: 2 });
    expect(rejectionOf(() => short.play(masterYi.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(short, "p1", "hand", masterYi.id)).toHaveLength(1);
  });

  it("can't be chosen by enemy spells and abilities at 16 XP, but can at 15 XP", () => {
    const stage = (xp: number) => {
      const game = makeGame(
        {
          p1: { base: [masterYi.id] },
          p2: { hand: [enemyTargetSpell.id] },
        },
        defs,
        [enemyTargetScript],
      );
      game.edit((draft) => {
        draft.players.p1.xp = xp;
        draft.turn.turnPlayer = "p2";
        draft.chain.priority = "p2";
      });
      return game;
    };

    const shrouded = stage(16);
    expect(rejectionOf(() => shrouded.play(enemyTargetSpell.id, { seat: "p2" })).code).toBe(
      "no_legal_targets",
    );

    const exposed = stage(15);
    exposed.play(enemyTargetSpell.id, { seat: "p2" });
    resolveAll(exposed);
    const [yiId] = namedIn(exposed, "p1", "base", masterYi.id);
    expect(exposed.state.cards[yiId!]!.exhausted).toBe(true);
  });
});
