import { produce } from "immer";
import { expect, it } from "vitest";
import {
  activeEffects,
  engineRules,
  killUnits,
  hashState,
  projectState,
  resolveMight,
  EFFECT_PROVIDERS,
  applyIntent,
  moveCard,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const defs: CardDefinitionMap = {
  ...DEFS,
  equipment: {
    ...DEFS.unit!,
    id: "equipment",
    name: "Test Equipment",
    type: "gear",
    tags: ["Equipment"],
    keywords: [{ id: "equip", value: { energy: 2 } }],
    abilities: [
      {
        id: "shield",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "shield" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
    effectText: [
      {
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
    ],
  },
};

function setup() {
  const initial = makeState();
  const unit = initial.players.p1.base[0]!;
  let gear = initial.players.p1.hand[0]!;
  const state = produce(initial, (draft) => {
    draft.cards[gear]!.defId = "equipment";
    gear = moveCard(draft, gear, { zone: "base", seat: "p1" });
    draft.runePools.p1.energy = 2;
  });
  return { state, unit, gear };
}

const apply = (state: GameState, intent: IntentInput) => applyIntent(state, intent, defs).state;

it("pays Equip [2] and transfers active text to the chosen unit", () => {
  const { state, unit, gear } = setup();
  expect(activeEffects(state, defs).map((effect) => effect.target)).toEqual([gear]);
  let next = apply(state, {
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
  if (next.pendingDecision) next = decide(next, [unit]);
  next = apply(next, { type: "passPriority", seat: "p1" });
  next = apply(next, { type: "passPriority", seat: "p2" });
  expect(next.runePools.p1.energy).toBe(0);
  expect(next.cards[gear]?.attachedTo).toBe(unit);
  expect(next.cards[unit]?.attachments).toEqual([gear]);
  expect(activeEffects(next, defs)).toMatchObject([
    { target: unit, op: { keyword: { id: "assault" } } },
  ]);
});

function resolve(state: GameState, definitions = defs) {
  const seat = state.chain.priority!;
  const next = applyIntent(state, { type: "passPriority", seat }, definitions).state;
  return applyIntent(next, { type: "passPriority", seat: seat === "p1" ? "p2" : "p1" }, definitions)
    .state;
}

it("Quick-Draw plays in Closed with Reaction timing and attaches on its Play Effect", () => {
  const { state, unit } = setup();
  const definitions: CardDefinitionMap = {
    ...defs,
    quick: {
      ...defs.equipment!,
      id: "quick",
      energyCost: 0,
      powerCost: [],
      keywords: [{ id: "quickDraw" }],
    },
    opener: {
      ...defs.equipment!,
      id: "opener",
      type: "spell",
      energyCost: 0,
      powerCost: [],
      keywords: [],
    },
  };
  const initial = produce(state, (draft) => {
    moveCard(draft, draft.players.p1.mainDeck[0]!, { zone: "hand", seat: "p1" });
    moveCard(draft, draft.players.p1.mainDeck[0]!, { zone: "hand", seat: "p1" });
    draft.cards[draft.players.p1.hand[0]!]!.defId = "opener";
    draft.cards[draft.players.p1.hand[1]!]!.defId = "quick";
  });
  const [first, second] = initial.players.p1.hand;
  const play = (before: GameState, cardId: typeof unit) =>
    applyIntent(
      before,
      {
        type: "playCard",
        seat: "p1",
        cardId,
      },
      definitions,
    ).state;
  const closed = play(play(initial, first!), second!);
  const entered = closed;
  expect(entered.chain.items.at(-1)).toMatchObject({
    origin: "triggered",
    abilityId: "kw:quickDraw:0",
  });
  const result = resolve(entered, definitions);
  expect(result.cards[unit]?.attachments).toHaveLength(1);
});

function decide(state: GameState, answer: unknown, definitions = defs) {
  const decision = state.pendingDecision!;
  return applyIntent(
    state,
    { type: "decide", seat: decision.seat, decisionId: decision.id, answer } as IntentInput,
    definitions,
  ).state;
}

it("Weaponmaster reattaches an Equipment for [A] less and pays the remaining Energy", () => {
  const { state, unit, gear } = setup();
  const definitions: CardDefinitionMap = {
    ...defs,
    equipment: {
      ...defs.equipment!,
      keywords: [{ id: "equip", value: { energy: 5, power: ["A"] } }],
      abilities: [
        {
          id: "equipDiscount",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "modifyCost", appliesTo: "equip", discountByEquipTargetMight: true },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    },
    master: {
      ...defs.unit!,
      id: "master",
      energyCost: 0,
      powerCost: [],
      keywords: [{ id: "weaponmaster" }],
    },
  };
  const initial = produce(state, (draft) => {
    draft.cards[gear]!.attachedTo = unit;
    draft.cards[unit]!.attachments = [gear];
    const card = moveCard(draft, draft.players.p1.mainDeck[0]!, { zone: "hand", seat: "p1" });
    draft.cards[card]!.defId = "master";
  });
  const played = applyIntent(
    initial,
    { type: "playCard", seat: "p1", cardId: initial.players.p1.hand[0]! },
    definitions,
  ).state;
  expect(played.pendingDecision).toMatchObject({ kind: "chooseObjects", options: [gear] });
  expect(activeEffects(played, definitions).some((effect) => effect.op.kind === "modifyCost")).toBe(
    false,
  );
  const resolveChoice = (pending: GameState) =>
    resolve(decide(pending, [gear], definitions), definitions);
  const result = resolveChoice(played);
  expect(hashState(resolveChoice(JSON.parse(JSON.stringify(played)) as GameState))).toBe(
    hashState(result),
  );
  const declined = resolve(decide(played, [], definitions), definitions);
  expect(declined.cards[gear]?.attachedTo).toBe(unit);
  expect(declined.runePools.p1.energy).toBe(2);
  const master = result.players.p1.base.find((id) => result.cards[id]!.defId === "master");
  expect(result.cards[gear]?.attachedTo).toBe(master);
  expect(result.cards[unit]?.attachments).toBeUndefined();
  expect(result.runePools.p1.energy).toBe(0);
});

it("a dying unit leaves its Equipment detached on the board", () => {
  const { state, unit, gear } = setup();
  const equipped = resolve(
    apply(state, { type: "activateAbility", seat: "p1", sourceId: gear, abilityId: "kw:equip:0" }),
  );
  const killed = produce(equipped, (draft) => {
    killUnits(draft, [unit], {
      rules: engineRules(),
      defs,
      cause: "instruction",
      attributedTo: null,
    });
  });
  expect(killed.cards[unit]).toBeUndefined();
  expect(killed.players.p1.base).toContain(gear);
  expect(killed.cards[gear]?.attachedTo).toBeUndefined();
  expect(activeEffects(killed, defs)).toMatchObject([
    { target: gear, op: { keyword: { id: "shield" } } },
  ]);
});

it.each([0, 1])("Equip instance %i can be activated for its own cost", (index) => {
  const { state, gear, unit } = setup();
  const definitions: CardDefinitionMap = {
    ...defs,
    equipment: {
      ...defs.equipment!,
      keywords: [
        { id: "equip", value: { energy: 1 } },
        { id: "equip", value: { energy: 2 } },
      ],
    },
  };
  const activated = applyIntent(
    state,
    { type: "activateAbility", seat: "p1", sourceId: gear, abilityId: `kw:equip:${index}` },
    definitions,
  ).state;
  expect(activated.runePools.p1.energy).toBe(1 - index);
  expect(resolve(activated, definitions).cards[gear]?.attachedTo).toBe(unit);
});

it("adds both attached Might Bonuses in layer 4", () => {
  const { state, gear, unit } = setup();
  const definitions: CardDefinitionMap = {
    ...defs,
    equipment: { ...defs.equipment!, mightBonus: 1 },
    heavy: { ...defs.equipment!, id: "heavy", mightBonus: 2 },
  };
  const initial = produce(state, (draft) => {
    const other = moveCard(draft, draft.players.p1.mainDeck[0]!, { zone: "base", seat: "p1" });
    draft.cards[other]!.defId = "heavy";
    draft.runePools.p1.energy = 4;
  });
  const other = initial.players.p1.base.at(-1)!;
  const equip = (before: GameState, sourceId: typeof gear) =>
    resolve(
      applyIntent(
        before,
        {
          type: "activateAbility",
          seat: "p1",
          sourceId,
          abilityId: "kw:equip:0",
        },
        definitions,
      ).state,
      definitions,
    );
  const result = equip(equip(initial, gear), other);
  expect(resolveMight(result, definitions, unit, EFFECT_PROVIDERS).effective).toBe(
    defs.unit!.might! + 3,
  );
});

it("returning an attached Equipment to hand removes its public link and Effect Text", () => {
  const { state, unit, gear } = setup();
  const equipped = resolve(
    apply(state, { type: "activateAbility", seat: "p1", sourceId: gear, abilityId: "kw:equip:0" }),
  );
  let hidden = gear;
  const returned = produce(equipped, (draft) => {
    hidden = moveCard(draft, gear, { zone: "hand", seat: "p1" });
  });
  const opponent = projectState(returned, "p2");
  expect(opponent.cards[unit]?.attachments).toBeUndefined();
  expect(opponent.cards[hidden]).toBeUndefined();
  expect(activeEffects(returned, defs)).toEqual([]);
});
