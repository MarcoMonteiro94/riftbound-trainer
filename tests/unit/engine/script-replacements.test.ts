import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  moveUnits,
  projectState,
  runSteps,
  killUnits,
  DEFAULT_RULES,
  type GameEvent,
  type GameState,
  type CardDefinitionMap,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

describe("script replacements", () => {
  it("plays a unit ready through its own entrance replacement", () => {
    const state = makeState();
    const cardId = state.players.p1.hand.find(
      (id) => DEFS[state.cards[id]!.defId]?.type === "unit",
    )!;
    const def = DEFS[state.cards[cardId]!.defId]!;
    const defs: CardDefinitionMap = {
      ...DEFS,
      [def.id]: {
        ...def,
        energyCost: 0,
        powerCost: [],
        abilities: [
          {
            id: "enterReady",
            kind: "replacement",
            event: "enterBoard",
            filter: { self: true },
            mode: "as",
            replaceWith: [{ kind: "modifyEntry", exhausted: false }],
          },
        ],
      },
    };
    const next = applyIntent(state, { type: "playCard", seat: "p1", cardId }, defs).state;
    const entered = next.players.p1.base.find((id) => !state.players.p1.base.includes(id))!;
    expect(next.cards[entered]?.exhausted).toBe(false);
  });
});

it("changes the entrance destination without dropping a previous readiness edit", () => {
  const state = makeState();
  const cardId = state.players.p1.hand[0]!;
  const defs: CardDefinitionMap = {
    ...DEFS,
    unit: {
      ...DEFS.unit!,
      energyCost: 0,
      powerCost: [],
      abilities: [
        {
          id: "ready",
          kind: "replacement",
          mode: "as",
          event: "enterBoard",
          filter: { self: true },
          replaceWith: [{ kind: "modifyEntry", exhausted: false }],
        },
        {
          id: "destination",
          kind: "replacement",
          mode: "as",
          event: "enterBoard",
          filter: { self: true },
          replaceWith: [{ kind: "modifyEntry", destination: { type: "battlefield" } }],
        },
      ],
    },
  };
  const asked = applyIntent(state, { type: "playCard", seat: "p1", cardId }, defs).state;
  // Both entrance replacements apply: the player orders them (372), either way
  // gives the same entrance since the edits touch different fields.
  expect(asked.pendingDecision?.kind).toBe("chooseMode");
  const after = applyIntent(
    asked,
    { type: "decide", seat: "p1", decisionId: asked.pendingDecision!.id, answer: ["0"] },
    defs,
  ).state;
  const entered = after.battlefields[0]!.units[0]!;
  expect(after.cards[entered]).toMatchObject({ exhausted: false, defId: "unit" });
});

it("kills the Hourglass instead, then heals, exhausts and recalls the friendly unit", () => {
  const before = makeState();
  const source = before.players.p1.base[0]!;
  const victim = before.players.p2.base[0]!;
  const setup = produce(before, (draft) => {
    draft.cards[source]!.defId = "hourglass";
    draft.players.p2.base = [];
    draft.battlefields[0]!.units.push(victim);
    draft.cards[victim]!.controller = "p1";
    draft.cards[victim]!.damage = 2;
  });
  const target = { bound: "event" } as const;
  const defs: CardDefinitionMap = {
    ...DEFS,
    hourglass: {
      ...DEFS.unit!,
      id: "hourglass",
      name: "Zhonya's Hourglass",
      type: "gear",
      abilities: [
        {
          id: "save",
          kind: "replacement",
          event: "kill",
          filter: { type: "unit", controller: "friendly" },
          mode: "instead",
          replaceWith: [
            { kind: "kill", target: "self" },
            { kind: "heal", target },
            { kind: "exhaust", target },
            { kind: "recall", target },
          ],
        },
      ],
    },
  };
  const events: GameEvent[] = [];
  const after = produce(setup, (draft) => {
    killUnits(
      draft,
      [victim],
      { cause: "instruction", attributedTo: null, rules: DEFAULT_RULES, defs },
      events,
    );
  });
  expect(after.players.p1.base).toContain(victim);
  expect(after.cards[victim]).toMatchObject({ damage: 0, exhausted: true });
  expect(after.players.p1.trash.map((id) => after.cards[id]!.defId)).toContain("hourglass");
  expect(events.filter((event) => event.kind === "unitKilled")).toHaveLength(1);
});

it("reveals Undertitan and adds two Energy only when Undertitan is revealed", () => {
  const initial = makeState();
  const top = initial.players.p1.mainDeck[0]!;
  const defs: CardDefinitionMap = {
    ...DEFS,
    undertitan: {
      ...DEFS.unit!,
      id: "undertitan",
      name: "Undertitan",
      abilities: [
        {
          id: "addOnReveal",
          kind: "replacement",
          event: "reveal",
          mode: "as",
          filter: { self: true, from: "mainDeck" },
          replaceWith: [{ kind: "add", energy: 2 }],
        },
      ],
    },
  };
  const state = produce(initial, (draft) => {
    draft.cards[top]!.defId = "undertitan";
  });
  const events: GameEvent[] = [];
  const source = state.players.p1.base[0]!;
  const revealed = produce(state, (draft) => {
    runSteps(
      draft,
      { source, controller: "p1", bindings: {}, targets: {}, modes: [] },
      [{ kind: "reveal", amount: 2 }],
      { rules: DEFAULT_RULES, defs, events },
    );
  });
  expect(revealed.players.p1.mainDeck).toEqual(state.players.p1.mainDeck);
  expect(events.flatMap((event) => (event.kind === "revealed" ? event.defIds : []))).toEqual([
    "undertitan",
    "unit",
  ]);
  expect(revealed.runePools.p1.energy).toBe(2);
});

it("skips only the next Move of the bound unit this turn", () => {
  const state = makeState();
  const unit = state.players.p1.base[0]!;
  const other = state.players.p2.base[0]!;
  const destination = { kind: "battlefield", id: state.battlefields[0]!.card } as const;
  const events: GameEvent[] = [];
  const after = produce(state, (draft) => {
    runSteps(
      draft,
      {
        source: unit,
        controller: "p1",
        bindings: { chosen: [unit] },
        targets: {},
        modes: [],
      },
      [
        {
          kind: "skip",
          event: "move",
          filter: { in: { bound: "chosen" } },
          window: { duration: "thisTurn", once: true },
        },
      ],
      { defs: DEFS, rules: DEFAULT_RULES, events },
    );
    const options = { cause: "effect", rules: DEFAULT_RULES, defs: DEFS } as const;
    expect(moveUnits(draft, [other], destination, options, events).moved).toEqual([other]);
    expect(moveUnits(draft, [unit], destination, options, events).moved).toEqual([]);
    expect(moveUnits(draft, [unit], destination, options, events).moved).toEqual([unit]);
  });
  expect(after.battlefields[0]!.units).toEqual([other, unit]);
});

it("declining a replacement preserves its use, accepting uses it, and the next turn resets it", () => {
  const initial = makeState();
  const source = initial.players.p1.base[0]!;
  const defs: CardDefinitionMap = {
    ...DEFS,
    unit: { ...DEFS.unit!, energyCost: 0, powerCost: [] },
    source: {
      ...DEFS.unit!,
      id: "source",
      abilities: [
        {
          id: "optional",
          kind: "replacement",
          event: "enterBoard",
          filter: { type: "unit" },
          mode: "as",
          may: true,
          limit: { per: "turn", times: 1 },
          replaceWith: [{ kind: "add", energy: 2 }],
        },
      ],
    },
  };
  let state = produce(initial, (draft) => {
    draft.cards[source]!.defId = "source";
    for (let i = 0; i < 2; ++i) {
      const id = cardInstanceId(`c${draft.nextInstance++}`);
      draft.cards[id] = { ...draft.cards[source]!, id, defId: "unit" };
      draft.players.p1.hand.push(id);
    }
  });
  const play = () => {
    const seat = state.turn.turnPlayer;
    state = applyIntent(
      state,
      { type: "playCard", seat, cardId: state.players[seat].hand[0]! },
      defs,
    ).state;
  };
  const decide = (answer: boolean) => {
    const decision = state.pendingDecision!;
    expect(decision.kind).toBe("yesNo");
    expect(decision.seat).toBe("p1");
    const opponentDecision = projectState(state, "p2").pendingDecision!;
    expect(opponentDecision.options).toEqual([null, null]);
    expect(opponentDecision.params).toEqual({ replacement: true });
    expect(opponentDecision.resume).toEqual({});
    const input = { type: "decide", seat: "p1", decisionId: decision.id, answer } as const;
    const restored = JSON.parse(JSON.stringify(state)) as GameState;
    const direct = applyIntent(state, input, defs);
    expect(applyIntent(restored, input, defs)).toEqual(direct);
    state = direct.state;
  };
  play();
  decide(false);
  expect(state.runePools.p1.energy).toBe(0);
  play();
  decide(true);
  expect(state.runePools.p1.energy).toBe(2);
  play();
  expect(state.pendingDecision).toBeNull();
  expect(state.runePools.p1.energy).toBe(2);
  state = applyIntent(state, { type: "endTurn", seat: "p1" }, defs).state;
  expect(state.turn.turnPlayer).toBe("p2");
  play();
  decide(true);
  expect(state.runePools.p1.energy).toBe(2);
});
