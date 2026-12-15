import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, hashState, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const tree = free("The Dreaming Tree");
const cleave = free("Cleave");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");

const poke: CardDefinition = {
  id: "poke-test",
  name: "Poke Test",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
};
const pokeScript = {
  name: "Poke Test",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
    ],
  },
};
const tapper: CardDefinition = {
  id: "tapper-test",
  name: "Tapper Test",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const tapperScript = {
  name: "Tapper Test",
  abilities: [
    {
      id: "tap",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
const defs = defsOf(tree, cleave, sergeant, gust, poke, tapper);
const extraScripts = [pokeScript, tapperScript];

function setup(hand: { p1?: string[]; p2?: string[] } = {}) {
  const game = makeGame(
    {
      p1: {
        hand: hand.p1 ?? [cleave.id, cleave.id],
        base: [sergeant.id],
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: {
        hand: hand.p2 ?? [],
        base: [sergeant.id],
        mainDeck: Array<string>(8).fill(gust.id),
      },
    },
    defs,
    extraScripts,
  );
  becomeField(game, 0, "The Dreaming Tree", "p1");
  const [mine] = namedIn(game, "p1", "base", sergeant.id);
  const [theirs] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p1", [mine!]);
  game.edit((draft) => {
    draft.players.p2.base = draft.players.p2.base.filter((id) => id !== theirs);
    draft.battlefields[0]!.units.push(theirs!);
  });
  return { game, mine: mine!, theirs: theirs! };
}

const gusts = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "hand", gust.id).length;

function castAt(game: Game, defId: string, target: string) {
  game.play(defId);
  const decision = game.state.pendingDecision;
  if (decision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("The Dreaming Tree: When a player chooses a friendly unit here with a spell for the first time each turn, they draw 1.", () => {
  it("is registered with a targeted spell trigger, a per-player limit and an event-player draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "The Dreaming Tree")).toBe(true);
    expect(CARD_SCRIPTS["The Dreaming Tree"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      trigger: {
        event: "targeted",
        sourceType: "spell",
        filter: { type: "unit", controller: "friendly", location: "here" },
      },
      effect: { kind: "draw", who: "eventPlayer", amount: 1 },
    });
  });

  it("draws 1 for the player who chooses a friendly unit here with a spell", () => {
    const { game, mine } = setup();
    castAt(game, cleave.id, mine);
    expect(gusts(game, "p1")).toBe(1);
    expect(gusts(game, "p2")).toBe(0);
  });

  it("triggers only on the first time each turn for the same player", () => {
    const { game, mine } = setup();
    castAt(game, cleave.id, mine);
    castAt(game, cleave.id, mine);
    expect(gusts(game, "p1")).toBe(1);
  });

  it("counts each player's first time separately and draws for the chooser, even on another player's turn", () => {
    const { game, mine } = setup({ p2: [poke.id] });
    castAt(game, cleave.id, mine);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    castAt(game, poke.id, mine);
    expect(gusts(game, "p1")).toBe(1);
    expect(gusts(game, "p2")).toBe(1);
  });

  it("does not trigger when the spell chooses an enemy unit here or a friendly unit elsewhere", () => {
    const { game, theirs } = setup();
    castAt(game, cleave.id, theirs);
    expect(gusts(game, "p1")).toBe(0);
    const away = setup();
    away.game.edit((draft) => {
      const other = away.mine;
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== other);
      draft.players.p1.base.push(other);
    });
    castAt(away.game, cleave.id, away.mine);
    expect(gusts(away.game, "p1")).toBe(0);
  });

  it("does not trigger for an ability that chooses a friendly unit here", () => {
    const game = makeGame(
      {
        p1: { base: [tapper.id, sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
      extraScripts,
    );
    becomeField(game, 0, "The Dreaming Tree", "p1");
    const [unit] = namedIn(game, "p1", "base", tapper.id);
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!, target!]);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit!,
      abilityId: "tap",
    });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target!]);
    resolveAll(game);
    expect(gusts(game, "p1")).toBe(0);
  });

  it("keeps hidden information hidden and replays deterministically", () => {
    const run = () => {
      const { game, mine } = setup();
      castAt(game, cleave.id, mine);
      const view = projectState(game.state, "p2");
      expect(view.cards[view.players.p1.hand[0]!]!.defId).toBe(HIDDEN_DEF_ID);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
