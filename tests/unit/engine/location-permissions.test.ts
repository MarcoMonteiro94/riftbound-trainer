import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  collectTriggers,
  engineRules,
  IllegalIntentError,
  legalIntents,
  markCleanup,
  moveCard,
  runTasks,
  settleChain,
  validPlayLocations,
  type CardDefinitionMap,
  type CardInstanceId,
  type ContinuousEffect,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type Location,
  type Seat,
} from "@/lib/sim/engine";
import { triggerConditionSchema } from "@/lib/sim/scripts";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/*
 * 355.2 (permissões de location), 822 Ambush e 830 Deploy (#64).
 */

const free = { domains: ["fury" as const], energyCost: 0, powerCost: [], tags: [] };

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  plain: { id: "plain", name: "Plain Unit", type: "unit", might: 2, ...free },
  ambusher: {
    id: "ambusher",
    name: "Ambusher",
    type: "unit",
    might: 2,
    keywords: [{ id: "ambush" }],
    ...free,
  },
  deployGear: {
    id: "deployGear",
    name: "Deploy Gear",
    type: "gear",
    keywords: [{ id: "deploy" }],
    ...free,
  },
  plainGear: { id: "plainGear", name: "Plain Gear", type: "gear", ...free },
  plainSpell: { id: "plainSpell", name: "Plain Spell", type: "spell", ...free },
};

type Zone = "hand" | "base" | "trash";

interface Placement {
  readonly defId: string;
  readonly seat: Seat;
  /** A zone of `seat`, or a battlefield index (as a unit or a gear, by its type). */
  readonly at: Zone | number;
}

/**
 * makeState with a second battlefield; `controllers[i]` controls battlefield
 * `i`. Returns the ids of `cards` in order.
 */
function board(
  cards: readonly Placement[],
  controllers: readonly (Seat | null)[] = [null, null],
): { state: GameState; ids: CardInstanceId[]; bfs: CardInstanceId[] } {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    const bf2 = cardInstanceId(`c${draft.nextInstance}`);
    draft.nextInstance += 1;
    draft.cards[bf2] = {
      id: bf2,
      defId: "battlefield",
      owner: "p2",
      controller: "p2",
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    draft.battlefields.push({
      card: bf2,
      owner: "p2",
      controller: null,
      contestedBy: null,
      units: [],
      gear: [],
      facedown: null,
      staged: { showdown: false, combat: false },
    });
    controllers.forEach((seat, i) => {
      draft.battlefields[i]!.controller = seat;
    });
    for (const c of cards) {
      const id = cardInstanceId(`c${draft.nextInstance}`);
      draft.nextInstance += 1;
      draft.cards[id] = {
        id,
        defId: c.defId,
        owner: c.seat,
        controller: c.seat,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      if (typeof c.at === "number") {
        const slot = DEFS[c.defId]!.type === "unit" ? "units" : "gear";
        draft.battlefields[c.at]![slot].push(id);
      } else {
        draft.players[c.seat][c.at].push(id);
      }
      ids.push(id);
    }
  });
  return { state, ids, bfs: state.battlefields.map((bf) => bf.card) };
}

const bfLoc = (id: CardInstanceId): Location => ({ kind: "battlefield", id });
const P1_BASE: Location = { kind: "base", seat: "p1" };

function play(state: GameState, cardId: CardInstanceId, location?: Location, rules?: EngineRules) {
  return applyIntent(
    state,
    { type: "playCard", seat: "p1", cardId, ...(location ? { location } : {}) },
    DEFS,
    rules,
  );
}

function rejection(fn: () => unknown): IllegalIntentCode | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

const pass = (state: GameState, seat: Seat) =>
  applyIntent(state, { type: "passPriority", seat }, DEFS).state;

/** Runs a Cleanup on `state` (319) and returns the state after it. */
function cleanupOf(state: GameState): GameState {
  return produce(state, (draft) => {
    markCleanup(draft, "boardChange");
    runTasks(draft, { defs: DEFS, rules: engineRules() });
  });
}

describe("validPlayLocations (355.2)", () => {
  it("gives a unit its Base and the battlefields its player controls by default (355.2.a)", () => {
    const { state, ids, bfs } = board([{ defId: "plain", seat: "p1", at: "hand" }], ["p1", "p2"]);
    expect(validPlayLocations(state, "p1", ids[0]!, DEFS)).toEqual([P1_BASE, bfLoc(bfs[0]!)]);
  });

  it("adds the battlefields a permission effect grants (355.2.b)", () => {
    const { state, ids, bfs } = board([{ defId: "plain", seat: "p1", at: "hand" }]);
    const permission: ContinuousEffect = {
      id: "effect:1",
      timestamp: 1,
      sourceId: bfs[0]!,
      target: "p1",
      layer: null,
      op: { kind: "permission", toLocation: "battlefield", types: ["unit"] },
      duration: "permanent",
    };
    const withEffect = (effect: ContinuousEffect): GameState => ({
      ...state,
      effects: [...state.effects, effect],
    });
    const granted = withEffect(permission);
    expect(validPlayLocations(granted, "p1", ids[0]!, DEFS)).toEqual([
      P1_BASE,
      bfLoc(bfs[0]!),
      bfLoc(bfs[1]!),
    ]);
    // A permission for other types, or for the other player, adds nothing.
    const forGear = withEffect({
      ...permission,
      op: { kind: "permission", toLocation: "battlefield", types: ["gear"] },
    });
    expect(validPlayLocations(forGear, "p1", ids[0]!, DEFS)).toEqual([P1_BASE]);
    const forP2 = withEffect({ ...permission, target: "p2" });
    expect(validPlayLocations(forP2, "p1", ids[0]!, DEFS)).toEqual([P1_BASE]);

    // And the play goes there.
    const { state: next } = play(granted, ids[0]!, bfLoc(bfs[1]!));
    expect(next.battlefields[1]!.units).toHaveLength(1);
  });

  it("`openOnly` grants only the battlefields no one occupies or controls (170.11.c)", () => {
    const permission = (state: GameState, source: CardInstanceId): GameState => ({
      ...state,
      effects: [
        {
          id: "effect:open",
          timestamp: 1,
          sourceId: source,
          target: "p1",
          layer: null,
          op: { kind: "permission", toLocation: "battlefield", openOnly: true },
          duration: "permanent",
        },
      ],
    });
    // Both battlefields open: both are granted.
    const open = board([{ defId: "plain", seat: "p1", at: "hand" }]);
    expect(
      validPlayLocations(permission(open.state, open.bfs[0]!), "p1", open.ids[0]!, DEFS),
    ).toEqual([P1_BASE, bfLoc(open.bfs[0]!), bfLoc(open.bfs[1]!)]);
    // 0 is occupied by p2's unit and 1 is controlled by p2: neither is open (p1 controls none).
    const shut = board(
      [
        { defId: "plain", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p2", at: 0 },
      ],
      ["p2", "p2"],
    );
    expect(
      validPlayLocations(permission(shut.state, shut.bfs[0]!), "p1", shut.ids[0]!, DEFS),
    ).toEqual([P1_BASE]);
    // Controlled but empty is not open either, and neither is occupied without control.
    const controlled = board([{ defId: "plain", seat: "p1", at: "hand" }], [null, "p2"]);
    expect(
      validPlayLocations(
        permission(controlled.state, controlled.bfs[0]!),
        "p1",
        controlled.ids[0]!,
        DEFS,
      ),
    ).toEqual([P1_BASE, bfLoc(controlled.bfs[0]!)]);
  });
});

describe("Ambush (822)", () => {
  it("plays to a battlefield the opponent controls where p1 has a unit; without one there it is rejected", () => {
    const { state, ids, bfs } = board(
      [
        { defId: "ambusher", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
        { defId: "plain", seat: "p2", at: 0 },
        { defId: "plain", seat: "p2", at: 1 },
      ],
      ["p2", "p2"],
    );
    const ambusher = ids[0]!;
    expect(validPlayLocations(state, "p1", ambusher, DEFS)).toEqual([P1_BASE, bfLoc(bfs[0]!)]);

    const { state: next } = play(state, ambusher, bfLoc(bfs[0]!));
    const units = next.battlefields[0]!.units.map((id) => next.cards[id]!);
    expect(
      units.filter((card) => card.defId === "ambusher" && card.controller === "p1"),
    ).toHaveLength(1);

    // Battlefield 1: only p2's unit there.
    expect(rejection(() => play(state, ambusher, bfLoc(bfs[1]!)))).toBe("invalid_location");
  });

  it("a unit without Ambush cannot be played where p1 only has units (355.2.a)", () => {
    const { state, ids, bfs } = board(
      [
        { defId: "plain", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
      ],
      ["p2", null],
    );
    expect(validPlayLocations(state, "p1", ids[0]!, DEFS)).toEqual([P1_BASE]);
    expect(rejection(() => play(state, ids[0]!, bfLoc(bfs[0]!)))).toBe("invalid_location");
  });

  it("granted twice changes nothing (822.2)", () => {
    const setup = board(
      [
        { defId: "ambusher", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
      ],
      ["p2", null],
    );
    const ambusher = setup.ids[0]!;
    const once = validPlayLocations(setup.state, "p1", ambusher, DEFS);
    const twice = produce(setup.state, (draft) => {
      for (const n of [1, 2]) {
        draft.effects.push({
          id: `effect:${n}`,
          timestamp: n,
          sourceId: setup.bfs[0]!,
          target: ambusher,
          layer: 3,
          op: { kind: "grantKeyword", keyword: { id: "ambush" } },
          duration: "permanent",
        });
      }
    });
    expect(validPlayLocations(twice, "p1", ambusher, DEFS)).toEqual(once);
    expect(once).toEqual([P1_BASE, bfLoc(setup.bfs[0]!)]);
  });

  it("gives [Reaction] only while being played to such a battlefield (822.1.b)", () => {
    const { state, ids, bfs } = board(
      [
        { defId: "ambusher", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: "hand" },
        { defId: "plainSpell", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
      ],
      ["p2", null],
    );
    const [ambusher, plain, spell] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    // A spell on the chain: a Closed State, where only Reactions are played (309.1.a).
    const closed = play(state, spell).state;
    expect(closed.chain.items).toHaveLength(1);
    expect(closed.chain.priority).toBe("p1");

    expect(rejection(() => play(closed, plain))).toBe("invalid_timing");
    expect(rejection(() => play(closed, ambusher, P1_BASE))).toBe("invalid_timing");
    const { state: next } = play(closed, ambusher, bfLoc(bfs[0]!));
    expect(next.battlefields[0]!.units.some((id) => next.cards[id]!.defId === "ambusher")).toBe(
      true,
    );

    // legalIntents offers only the Ambush battlefield there.
    const offered = legalIntents(closed, "p1", DEFS).filter(
      (intent) => intent.type === "playCard" && intent.cardId === ambusher,
    );
    expect(offered).toEqual([
      { type: "playCard", seat: "p1", cardId: ambusher, location: bfLoc(bfs[0]!) },
    ]);
  });

  it("is no longer valid when no unit is left there before finalization completes (822.3)", () => {
    const { state, ids, bfs } = board(
      [
        { defId: "ambusher", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
      ],
      ["p2", null],
    );
    const lone = ids[1]!;
    // A choice of step 2 that, for any reason, takes p1's unit away from there.
    const rules = engineRules({
      finalization: {
        chooseHooks: [
          (draft) => {
            if (draft.battlefields[0]!.units.includes(lone)) {
              moveCard(draft, lone, { zone: "base", seat: "p1" });
            }
          },
        ],
      },
    });
    expect(rejection(() => play(state, ids[0]!, bfLoc(bfs[0]!), rules))).toBe("invalid_location");
    // The same hook does not stop a play to the Base.
    expect(play(state, ids[0]!, P1_BASE, rules).state.players.p1.base).toHaveLength(3);
  });

  it("legalIntents offers the Ambush battlefields in the Main Phase", () => {
    const { state, ids, bfs } = board(
      [
        { defId: "ambusher", seat: "p1", at: "hand" },
        { defId: "plain", seat: "p1", at: 0 },
      ],
      ["p2", null],
    );
    const locations = legalIntents(state, "p1", DEFS)
      .filter((intent) => intent.type === "playCard" && intent.cardId === ids[0])
      .map((intent) => (intent as { location?: Location }).location);
    expect(locations).toEqual([P1_BASE, bfLoc(bfs[0]!)]);
  });
});

describe("Deploy (830)", () => {
  it("is played only to a battlefield (830.1.b): any one, never the Base", () => {
    const { state, ids, bfs } = board(
      [{ defId: "deployGear", seat: "p1", at: "hand" }],
      ["p2", null],
    );
    const gear = ids[0]!;
    expect(validPlayLocations(state, "p1", gear, DEFS)).toEqual([bfLoc(bfs[0]!), bfLoc(bfs[1]!)]);
    expect(rejection(() => play(state, gear, P1_BASE))).toBe("invalid_location");
    expect(rejection(() => play(state, gear))).toBe("invalid_location");

    const { state: next } = play(state, gear, bfLoc(bfs[0]!));
    const placed = next.battlefields[0]!.gear;
    expect(placed).toHaveLength(1);
    expect(next.cards[placed[0]!]).toMatchObject({ defId: "deployGear", controller: "p1" });
    expect(next.cards[placed[0]!]!.exhausted).toBe(false);
  });

  it("stays at its battlefield after the Cleanup (830.1.b.3)", () => {
    const { state, bfs } = board([{ defId: "deployGear", seat: "p1", at: 0 }]);
    const after = cleanupOf(state);
    expect(after.battlefields[0]!.gear).toHaveLength(1);
    expect(after.players.p1.base.some((id) => after.cards[id]!.defId === "deployGear")).toBe(false);
    expect(bfs).toHaveLength(2);
  });

  it("a gear without Deploy at a battlefield is still recalled (323.6, #8)", () => {
    const { state } = board([{ defId: "plainGear", seat: "p1", at: 0 }]);
    const after = cleanupOf(state);
    expect(after.battlefields[0]!.gear).toEqual([]);
    expect(after.players.p1.base.some((id) => after.cards[id]!.defId === "plainGear")).toBe(true);
  });

  it("a gear without Deploy keeps going to its Base and rejects a battlefield", () => {
    const { state, ids, bfs } = board(
      [{ defId: "plainGear", seat: "p1", at: "hand" }],
      ["p1", null],
    );
    expect(validPlayLocations(state, "p1", ids[0]!, DEFS)).toEqual([P1_BASE]);
    expect(rejection(() => play(state, ids[0]!, bfLoc(bfs[0]!)))).toBe("invalid_location");
    const { state: next } = play(state, ids[0]!);
    expect(next.players.p1.base.some((id) => next.cards[id]!.defId === "plainGear")).toBe(true);
  });

  it("legalIntents offers each battlefield for a Deploy gear", () => {
    const { state, ids, bfs } = board([{ defId: "deployGear", seat: "p1", at: "hand" }]);
    const offered = legalIntents(state, "p1", DEFS).filter(
      (intent) => intent.type === "playCard" && intent.cardId === ids[0],
    );
    expect(offered).toEqual([
      { type: "playCard", seat: "p1", cardId: ids[0], location: bfLoc(bfs[0]!) },
      { type: "playCard", seat: "p1", cardId: ids[0], location: bfLoc(bfs[1]!) },
    ]);
  });

  it('"When an opponent holds here, kill this" triggers on a forged hold and kills it (830.1.b)', () => {
    const { state, ids, bfs } = board(
      [
        { defId: "deployGear", seat: "p1", at: 0 },
        { defId: "plain", seat: "p2", at: 0 },
      ],
      ["p2", null],
    );
    const gear = ids[0]!;
    const hold = (seat: Seat, battlefield: CardInstanceId): GameEvent => ({
      kind: "scored",
      seat,
      battlefield,
      method: "hold",
    });

    expect(collectTriggers(state, [hold("p2", bfs[0]!)], DEFS)).toEqual([
      {
        controller: "p1",
        sourceId: gear,
        defId: "deployGear",
        abilityId: "kw:deploy:0",
        eventBattlefield: bfs[0]!,
        ability: expect.objectContaining({ trigger: expect.objectContaining({ here: true }) }),
      },
    ]);
    // Not when p1 holds, nor a hold elsewhere, nor a conquer.
    expect(collectTriggers(state, [hold("p1", bfs[0]!)], DEFS)).toEqual([]);
    expect(collectTriggers(state, [hold("p2", bfs[1]!)], DEFS)).toEqual([]);
    expect(
      collectTriggers(
        state,
        [{ kind: "scored", seat: "p2", battlefield: bfs[0]!, method: "conquer" }],
        DEFS,
      ),
    ).toEqual([]);

    // Deploy removed (801.3): no trigger.
    const removed: GameState = {
      ...state,
      effects: [
        {
          id: "effect:9",
          timestamp: 9,
          sourceId: bfs[0]!,
          target: gear,
          layer: 3,
          op: { kind: "removeKeyword", keyword: "deploy" },
          duration: "permanent",
        },
      ],
    };
    expect(collectTriggers(removed, [hold("p2", bfs[0]!)], DEFS)).toEqual([]);

    // Through the chain: the trigger resolves and kills the gear.
    const queued = produce(state, (draft) => {
      settleChain(draft, {
        defs: DEFS,
        rules: engineRules(),
        prior: { events: [hold("p2", bfs[0]!)], before: state },
      });
    });
    expect(queued.chain.items).toHaveLength(1);
    const resolved = pass(pass(queued, queued.chain.priority!), "p2");
    expect(resolved.battlefields[0]!.gear).toEqual([]);
    expect(resolved.players.p1.trash.map((id) => resolved.cards[id]!.defId)).toContain(
      "deployGear",
    );
  });
});

describe("scripts: the here trigger condition", () => {
  it("accepts here: true only", () => {
    expect(
      triggerConditionSchema.safeParse({ event: "scored", method: "hold", here: true }).success,
    ).toBe(true);
    expect(triggerConditionSchema.safeParse({ event: "scored", here: false }).success).toBe(false);
  });
});
