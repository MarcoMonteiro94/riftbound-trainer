import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { findCatalogCard, toCardDefinition } from "@/lib/sim/cards";
import {
  applyIntent,
  engineRules,
  keywordValue,
  moveCard,
  prospectiveCost,
  projectState,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Step,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const rules = engineRules();
const hopeful = "noxus-hopeful";
const levelUnit = {
  ...DEFS.unit!,
  id: "levelUnit",
  keywords: [
    {
      id: "level",
      value: 3,
      ability: {
        id: "assault",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "assault" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
} as const;
const empowerUnit = {
  ...DEFS.unit!,
  id: "empowerUnit",
  keywords: [
    { id: "empower", value: { energy: 1 }, alternativeCosts: [{ power: ["C"] }] },
    {
      id: "empowered",
      ability: {
        id: "drawOnEmpower",
        kind: "triggered",
        trigger: { event: "becameEmpowered", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
} as const;
const repeatEmpower = {
  id: "empowerAgain",
  kind: "activated",
  cost: {},
  effect: { kind: "empower", target: "self" } as Step,
} as const;

const cycleEmpower = {
  id: "cycleEmpower",
  kind: "activated",
  cost: {},
  effect: {
    kind: "sequence",
    steps: [
      { kind: "empower", target: "self" },
      { kind: "disempower", target: "self" },
    ],
  },
} as const;

const defs: CardDefinitionMap = {
  ...DEFS,
  [hopeful]: toCardDefinition(findCatalogCard("Noxus Hopeful")!),
  levelUnit,
  empowerUnit: { ...empowerUnit, abilities: [repeatEmpower, cycleEmpower] },
};
const apply = (state: GameState, intent: IntentInput) => applyIntent(state, intent, defs);
function resolve(state: GameState) {
  const first = apply(state, { type: "passPriority", seat: "p1" });
  const second = apply(first.state, { type: "passPriority", seat: "p2" });
  return { state: second.state, events: [...first.events, ...second.events] };
}

describe("Legion", () => {
  function setup() {
    return produce(makeState(), (draft) => {
      draft.cards[draft.players.p1.mainDeck[0]!]!.defId = hopeful;
      draft.cards[draft.players.p1.mainDeck[1]!]!.defId = hopeful;
      draft.cards[draft.players.p1.hand[0]!]!.defId = "zeroUnit";
      draft.players.p1.hand.push(...draft.players.p1.mainDeck.splice(0));
      draft.runePools.p1.energy = 4;
    });
  }

  const energy = (state: GameState, card: CardInstanceId) =>
    prospectiveCost(state, "p1", card, defs[hopeful]!, defs, rules)?.energy;

  it("prices two Noxus Hopefuls at 4 until a third card is Finalized, then both at 2", () => {
    const state = setup();
    const [firstPlay, a, b] = state.players.p1.hand;
    expect([energy(state, a!), energy(state, b!)]).toEqual([4, 4]);
    const played = apply(state, {
      type: "playCard",
      seat: "p1",
      cardId: firstPlay!,
      location: { kind: "base" },
    }).state;
    expect([energy(played, a!), energy(played, b!)]).toEqual([2, 2]);
    const discounted = apply(played, {
      type: "playCard",
      seat: "p1",
      cardId: a!,
      location: { kind: "base" },
    }).state;
    expect(discounted.runePools.p1.energy).toBe(2);
  });

  it("does not count the same physical card after it Returns to Hand", () => {
    const state = setup();
    const first = apply(state, {
      type: "playCard",
      seat: "p1",
      cardId: state.players.p1.hand[1]!,
      location: { kind: "base" },
    }).state;
    expect(first.runePools.p1.energy).toBe(0);
    const returned = produce(first, (draft) => {
      moveCard(draft, draft.players.p1.base.at(-1)!, { zone: "hand", seat: "p1" });
    });
    expect(energy(returned, returned.players.p1.hand.at(-1)!)).toBe(4);
    expect(energy(returned, returned.players.p1.hand[1]!)).toBe(2);
    const opponent = projectState(returned, "p2");
    expect(opponent.finalizedThisTurn.p1).toEqual([null]);
    expect(opponent).not.toHaveProperty("hiddenFinalizedCards");
    const replayed = produce(returned, (draft) => {
      draft.runePools.p1.energy = 4;
    });
    expect(
      apply(replayed, {
        type: "playCard",
        seat: "p1",
        cardId: replayed.players.p1.hand.at(-1)!,
        location: { kind: "base" },
      }).state.runePools.p1.energy,
    ).toBe(0);
  });

  it("does not count a Token Finalized on the Chain", () => {
    const state = produce(setup(), (draft) => {
      draft.cards[draft.players.p1.hand[0]!]!.token = true;
    });
    const [token, other] = state.players.p1.hand;
    const played = apply(state, {
      type: "playCard",
      seat: "p1",
      cardId: token!,
      location: { kind: "base" },
    }).state;
    expect(energy(played, other!)).toBe(4);
  });
});

it("Level 3 grants Assault at 3 XP and loses it again below 3 XP", () => {
  const base = makeState();
  const source = base.players.p1.base[0]!;
  const two = produce(base, (draft) => {
    draft.cards[source]!.defId = "levelUnit";
    draft.players.p1.xp = 2;
  });
  const three = produce(two, (draft) => {
    draft.players.p1.xp = 3;
  });
  const one = produce(three, (draft) => {
    draft.players.p1.xp = 1;
  });
  const assault = (state: GameState) =>
    keywordValue(state, defs, source, "assault", rules.effectProviders);
  expect([assault(two), assault(three), assault(one)]).toEqual([0, 1, 0]);
});

it.each([0, 1])("Empower pays cost option %i and triggers the draw once", (costChoice) => {
  const sourceId = makeState().players.p1.base[0]!;
  const initial = produce(makeState(), (draft) => {
    draft.cards[sourceId]!.defId = "empowerUnit";
    draft.runePools.p1.energy = 1;
    draft.runePools.p1.power.fury = 1;
  });
  const activate = {
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
    costChoice,
  } as const;
  const onChain = apply(initial, activate).state;
  expect(onChain.runePools.p1.energy).toBe(costChoice === 0 ? 0 : 1);
  expect(onChain.runePools.p1.power.fury ?? 0).toBe(costChoice === 1 ? 0 : 1);
  const empowered = resolve(onChain);
  expect(empowered.state.cards[sourceId]?.empowered).toBe(true);
  expect(empowered.events.filter((event) => event.kind === "becameEmpowered")).toHaveLength(1);
  const drawn = resolve(empowered.state).state;
  expect(drawn.players.p1.hand).toHaveLength(2);
  expect(() => apply(drawn, activate)).toThrow(/cannot be used now/);
  const duplicate = resolve(
    apply(drawn, { ...activate, abilityId: "empowerAgain", costChoice: 0 }).state,
  );
  expect(duplicate.events.some((event) => event.kind === "becameEmpowered")).toBe(false);
  expect(duplicate.state.players.p1.hand).toHaveLength(2);
});

it("queues the trigger at the transition even if the next instruction Disempowers the source", () => {
  const sourceId = makeState().players.p1.base[0]!;
  const initial = produce(makeState(), (draft) => {
    draft.cards[sourceId]!.defId = "empowerUnit";
  });
  const activated = apply(initial, {
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "cycleEmpower",
  }).state;
  const resolved = resolve(activated);
  expect(resolved.state.cards[sourceId]?.empowered).toBeUndefined();
  expect(resolve(resolved.state).state.players.p1.hand).toHaveLength(2);
  expect(resolve(activated)).toEqual(resolved);
});
