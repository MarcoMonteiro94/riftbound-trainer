import { describe, expect, it } from "vitest";
import {
  assertConservation,
  hashState,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type CardDefinitionMap,
} from "@/lib/sim/engine";
import { defsOf, makeGame, namedIn, resolveAll, type Game } from "../scripts/lot-308/helpers";

const card = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...extra,
});

const caster = card("caster", "unit", { might: 1 });
const casterBanish = card("caster-banish", "unit", { might: 1 });
const casterFlow = card("caster-flow", "unit", { might: 1 });
const victimSpell = card("victim-spell", "spell", { energyCost: 4, powerCost: ["chaos"] });
const flowSpell = card("flow-spell", "spell", {
  energyCost: 3,
  powerCost: [],
  keywords: [{ id: "flow", value: { energy: 1 } }],
});
const counter = card("counter", "spell", {
  energyCost: 0,
  powerCost: [],
  keywords: [{ id: "reaction" }],
});
const filler = card("filler", "unit", { might: 1 });

const casterScript = {
  name: "caster",
  abilities: [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell" },
        cost: { ignore: { all: true } },
        afterPlay: "recycle",
      },
    },
  ],
};

const casterBanishScript = {
  name: "caster-banish",
  abilities: [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell" },
        cost: { ignore: { all: true } },
        afterPlay: "banish",
      },
    },
  ],
};

const casterFlowScript = {
  name: "caster-flow",
  abilities: [
    {
      id: "onPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell" },
      },
    },
  ],
};

const victimScript = {
  name: "victim-spell",
  abilities: [],
  effect: { kind: "draw", amount: 1 },
};

const flowScript = { name: "flow-spell", abilities: [] };

const counterScript = {
  name: "counter",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "item" },
      { kind: "counter", target: { bound: "item" } },
    ],
  },
};

const SCRIPTS = [
  casterScript,
  casterBanishScript,
  casterFlowScript,
  victimScript,
  flowScript,
  counterScript,
];

const DEFS: CardDefinitionMap = defsOf(
  caster,
  casterBanish,
  casterFlow,
  victimSpell,
  flowSpell,
  counter,
  filler,
);

function toTrash(game: Game, id: CardInstanceId): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat: "p1" });
  });
  return moved;
}

function passPriority(game: Game) {
  const seat = game.state.chain.priority;
  if (seat === null) throw new Error("No player has Priority");
  return game.apply({ type: "passPriority", seat });
}

describe("playCardFrom (E16, #308)", () => {
  it("plays a spell from the trash as a new chain object, ignoring its cost and recycling it on exit", () => {
    const game = makeGame(
      { p1: { hand: [caster.id, victimSpell.id], mainDeck: [filler.id] } },
      DEFS,
      SCRIPTS,
    );
    const [casterDefId] = [caster.id];
    const spellInHand = game.state.players.p1.hand[1]!;
    const oldId = toTrash(game, spellInHand);
    game.play(casterDefId);
    let sawNewObject = false;
    for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard += 1) {
      const item = game.state.chain.items.find(
        (candidate) =>
          candidate.kind === "card" &&
          game.state.cards[candidate.sourceId!]?.defId === victimSpell.id,
      );
      if (item) {
        expect(item.sourceId).not.toBe(oldId);
        expect(game.state.cards[oldId]).toBeUndefined();
        sawNewObject = true;
      }
      passPriority(game);
    }
    expect(sawNewObject).toBe(true);
    expect(game.state.chain.items).toHaveLength(0);
    expect(namedIn(game, "p1", "mainDeck", victimSpell.id)).toHaveLength(1);
    expect(game.state.players.p1.hand.some((id) => game.state.cards[id]?.defId === filler.id)).toBe(
      true,
    );
    assertConservation(game.state);
  });

  it("a Counter interacts with the played spell and the exit destination still applies", () => {
    const game = makeGame(
      {
        p1: { hand: [casterBanish.id, victimSpell.id], mainDeck: [filler.id] },
        p2: { hand: [counter.id] },
      },
      DEFS,
      SCRIPTS,
    );
    const spellInHand = game.state.players.p1.hand[1]!;
    toTrash(game, spellInHand);
    const counterId = game.state.players.p2.hand[0]!;
    game.play(casterBanish.id);
    for (let guard = 0; guard < 20; guard += 1) {
      const hasSpell = game.state.chain.items.some(
        (item) =>
          item.kind === "card" &&
          item.status === "finalized" &&
          game.state.cards[item.sourceId!]?.defId === victimSpell.id,
      );
      if (hasSpell && game.state.chain.priority === "p1") break;
      passPriority(game);
    }
    expect(game.state.chain.items.some((item) => item.kind === "card")).toBe(true);
    passPriority(game); // p1 passes to p2
    expect(game.state.chain.priority).toBe("p2");
    game.apply({ type: "playCard", seat: "p2", cardId: counterId });
    resolveAll(game);
    expect(namedIn(game, "p1", "banishment", victimSpell.id)).toHaveLength(1);
    expect(game.state.players.p1.hand.some((id) => game.state.cards[id]?.defId === filler.id)).toBe(
      false,
    );
    assertConservation(game.state);
  });

  it("Flow applies when the card played from trash has [Flow], and banishes it on exit", () => {
    const game = makeGame({ p1: { hand: [casterFlow.id, flowSpell.id] } }, DEFS, SCRIPTS);
    const flowInHand = game.state.players.p1.hand[1]!;
    toTrash(game, flowInHand);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    game.play(casterFlow.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "banishment", flowSpell.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [caster.id, victimSpell.id], mainDeck: [filler.id] } },
        DEFS,
        SCRIPTS,
      );
      const spellInHand = game.state.players.p1.hand[1]!;
      toTrash(game, spellInHand);
      game.play(caster.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
