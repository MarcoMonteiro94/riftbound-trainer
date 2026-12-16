import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, moveCard, type CardDefinition } from "@/lib/sim/engine";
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

const providers = DEFAULT_RULES.effectProviders;
const shroud = free("Twilight Shroud");
const realShroud = def("Twilight Shroud");
const sergeant = free("Vanguard Sergeant");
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
const friendlyTargetSpell: CardDefinition = {
  id: "friendly-target-spell",
  name: "Friendly Target Spell",
  type: "spell",
  domains: ["calm"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "exhaust", target: { bound: "target" } },
    ],
  },
};
const scripts = [
  { name: "Enemy Target Spell", abilities: [], effect: enemyTargetSpell.effect },
  { name: "Friendly Target Spell", abilities: [], effect: friendlyTargetSpell.effect },
];
const defs = defsOf(shroud, sergeant, poro, enemyTargetSpell, friendlyTargetSpell);

const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Twilight Shroud: Give a friendly unit +1 Might this turn. It can't be chosen by enemy spells and abilities this turn. [Flow] [2].", () => {
  it("is registered with Flow 2 and the Might + untargetable steps", () => {
    expect(CARD_SCRIPTS["Twilight Shroud"]!.keywords).toEqual([
      { id: "flow", value: { energy: 2 } },
    ]);
    expect(CARD_SCRIPTS["Twilight Shroud"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "unit" },
        { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
        { kind: "createDelayed" },
      ],
    });
  });

  it("gives +1 Might this turn and makes the unit untargetable by enemy spells and abilities", () => {
    const game = makeGame(
      {
        p1: { hand: [shroud.id], base: [sergeant.id] },
        p2: { hand: [enemyTargetSpell.id] },
      },
      defs,
      scripts,
    );
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.play(shroud.id);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(5);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    expect(rejectionOf(() => game.play(enemyTargetSpell.id, { seat: "p2" })).code).toBe(
      "no_legal_targets",
    );
  });

  it("does not stop friendly spells and abilities from choosing the unit", () => {
    const game = makeGame(
      {
        p1: { hand: [shroud.id, friendlyTargetSpell.id], base: [sergeant.id] },
        p2: { base: [poro.id] },
      },
      defs,
      scripts,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    game.play(shroud.id);
    resolveAll(game);
    expect(mightOf(game, ally!)).toBe(5);
    game.play(friendlyTargetSpell.id);
    resolveAll(game);
    expect(game.state.cards[ally!]!.exhausted).toBe(true);
  });

  it("expires at the end of the turn", () => {
    const game = makeGame(
      {
        p1: {
          hand: [shroud.id],
          base: [sergeant.id],
          mainDeck: Array<string>(10).fill(poro.id),
        },
        p2: { hand: [enemyTargetSpell.id], mainDeck: Array<string>(10).fill(poro.id) },
      },
      defs,
      scripts,
    );
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.play(shroud.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.turn.turnPlayer).toBe("p2");
    game.play(enemyTargetSpell.id, { seat: "p2" });
    resolveAll(game);
    expect(game.state.cards[target!]!.exhausted).toBe(true);
  });

  it("rejects when there is no friendly unit to choose", () => {
    const game = makeGame({ p1: { hand: [shroud.id] }, p2: { base: [poro.id] } }, defs, scripts);
    expect(rejectionOf(() => game.play(shroud.id)).code).toBe("no_legal_targets");
  });

  it("is playable from the trash for its Flow cost and is banished afterwards", () => {
    const realDefs = defsOf(realShroud, poro, sergeant);
    const game = makeGame({ p1: { hand: [realShroud.id], base: [poro.id] } }, realDefs);
    const [spell] = namedIn(game, "p1", "hand", realShroud.id);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
    });
    setPool(game, 2);
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "banishment", realShroud.id)).toHaveLength(1);
    expect(mightOf(game, ally!)).toBe(3);
  });
});
