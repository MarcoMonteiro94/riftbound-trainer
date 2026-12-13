import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import {
  applyIntent,
  assertConservation,
  keywordsOf,
  moveCard,
  mintInstanceId,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";

const DEFS: CardDefinitionMap = { ...DECK_DEFS, ...TOKEN_DEFINITIONS };

/** p1 has a Shadow Clone token in the Base; p2 an enemy unit holds battlefield 0. */
function start(trashUnits = 1) {
  let clone!: CardInstanceId;
  const state = produce(
    buildState({ p1: { base: [], hand: [] }, p2: { base: ["b-unit-1"] } }),
    (draft) => {
      clone = mintInstanceId(draft);
      draft.cards[clone] = {
        id: clone,
        defId: "token:Shadow Clone",
        owner: "p1",
        controller: "p1",
        token: true,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
        timestamp: draft.nextTimestamp++,
      };
      draft.players.p1.base.push(clone);
      const enemy = draft.players.p2.base.find((id) => draft.cards[id]!.defId === "b-unit-1")!;
      moveCard(draft, enemy, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.battlefields[0]!.controller = "p2";
      for (let i = 0; i < trashUnits; i += 1) {
        const id = mintInstanceId(draft);
        draft.cards[id] = {
          id,
          defId: "a-unit-1",
          owner: "p1",
          controller: "p1",
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players.p1.trash.push(id);
      }
    },
  );
  return { state, clone };
}

function attack(state: GameState, clone: CardInstanceId) {
  return applyIntent(
    state,
    {
      type: "standardMove",
      seat: "p1",
      unitIds: [clone],
      destination: { kind: "battlefield", id: state.battlefields[0]!.card },
    },
    DEFS,
  );
}

/** The attack, then both players pass so the trigger resolves; stops at its first decision. */
function resolveTrigger(state: GameState, clone: CardInstanceId): GameState {
  let next = attack(state, clone).state;
  for (let guard = 0; guard < 6 && next.pendingDecision === null; guard += 1) {
    const seat = next.chain.priority;
    if (next.chain.items.length === 0 || seat === null) break;
    next = applyIntent(next, { type: "passPriority", seat }, DEFS).state;
  }
  return next;
}

function answer(state: GameState, value: unknown): GameState {
  const decision = state.pendingDecision!;
  return applyIntent(
    state,
    { type: "decide", seat: decision.seat, decisionId: decision.id, answer: value },
    DEFS,
  ).state;
}

const inTrash = (state: GameState, seat: "p1" | "p2") =>
  state.players[seat].trash.map((id) => state.cards[id]!.defId);
const assault = (state: GameState, clone: CardInstanceId) =>
  keywordsOf(state, DEFS, clone).find(({ id }) => id === "assault")?.value;

describe("Shadow Clone: 'When I attack, you may banish a unit from your trash. If you do, give me [Assault 4] this turn' (#199)", () => {
  it("attacking puts its trigger on the chain, and it is a Shadow Clone token", () => {
    const { state, clone } = start();
    const result = attack(state, clone);
    expect(result.state.chain.items).toEqual([
      expect.objectContaining({ kind: "ability", origin: "triggered", sourceId: clone }),
    ]);
    expect(result.state.cards[clone]).toMatchObject({ token: true, defId: "token:Shadow Clone" });
    expect(assault(result.state, clone)).toBeUndefined();
  });

  it("banishing the only unit of its trash gives it Assault 4", () => {
    const { state, clone } = start();
    let next = resolveTrigger(state, clone);
    expect(next.pendingDecision).toMatchObject({ seat: "p1" });
    next = answer(next, true);
    expect(inTrash(next, "p1")).toEqual([]);
    expect(next.players.p1.banishment.map((id) => next.cards[id]!.defId)).toEqual(["a-unit-1"]);
    expect(assault(next, clone)).toBe(4);
    assertConservation(next);
  });

  it("asks which unit to banish when there are several, and only banishes that one", () => {
    const { state, clone } = start(2);
    let next = answer(resolveTrigger(state, clone), true);
    expect(next.pendingDecision).toMatchObject({ seat: "p1" });
    const [first, second] = next.players.p1.trash;
    next = answer(next, [second]);
    expect(next.players.p1.trash).toEqual([first]);
    expect(assault(next, clone)).toBe(4);
    assertConservation(next);
  });

  it("only a unit of its controller's trash can be banished", () => {
    const { state, clone } = start(0);
    const enemyTrash = produce(state, (draft) => {
      const id = mintInstanceId(draft);
      draft.cards[id] = {
        id,
        defId: "b-unit-1",
        owner: "p2",
        controller: "p2",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players.p2.trash.push(id);
    });
    const next = answer(resolveTrigger(enemyTrash, clone), true);
    expect(next.pendingDecision).toBeNull();
    expect(inTrash(next, "p2")).toEqual(["b-unit-1"]);
    expect(assault(next, clone)).toBeUndefined();
  });

  it("declining banishes nothing and gives no Assault", () => {
    const { state, clone } = start();
    const next = answer(resolveTrigger(state, clone), false);
    expect(inTrash(next, "p1")).toEqual(["a-unit-1"]);
    expect(assault(next, clone)).toBeUndefined();
  });

  it("with no unit in its trash, 'if you do' does not happen", () => {
    const { state, clone } = start(0);
    let next = resolveTrigger(state, clone);
    if (next.pendingDecision !== null) next = answer(next, true);
    expect(next.pendingDecision).toBeNull();
    expect(assault(next, clone)).toBeUndefined();
  });

  it("the Assault is an effect of this turn only", () => {
    const { state, clone } = start();
    const next = answer(resolveTrigger(state, clone), true);
    expect(next.effects).toContainEqual(
      expect.objectContaining({ target: clone, duration: "thisTurn" }),
    );
  });
});
