import { produce } from "immer";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_RULES,
  EFFECT_PROVIDERS,
  InternalEngineError,
  abilityUseKey,
  activeEffects,
  addEffect,
  applyIntent,
  engineRules,
  isInactive,
  keywordsOf,
  markAbilityUsed,
  moveCard,
  passiveEffects,
  projectState,
  resolveMight,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type EffectProvider,
  type GameState,
} from "@/lib/sim/engine";
import { effectSpecSchema, validateScript } from "@/lib/sim/scripts";

import { buildState } from "./fixtures/build-state";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";

const PROVIDERS = DEFAULT_RULES.effectProviders;

const shieldHere: Ability = {
  id: "shieldHere",
  kind: "passive",
  effects: [
    {
      affects: { type: "unit", controller: "friendly", location: "here" },
      op: { kind: "grantKeyword", keyword: { id: "shield" } },
      duration: "whileSourceOnBoard",
    },
  ],
};

function unitDef(id: string, abilities: readonly Ability[], might = 2): CardDefinition {
  return {
    id,
    name: id,
    type: "unit",
    domains: ["fury"],
    energyCost: 3,
    powerCost: [],
    might,
    tags: [],
    abilities,
  };
}

const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  // "Friendly units here have [Shield]."
  warden: unitDef("warden", [shieldHere]),
  // "While you have 2 or more cards in hand, I have +1 :rb_might:."
  hoarder: unitDef("hoarder", [
    {
      id: "hoard",
      kind: "passive",
      condition: { kind: "handSize", whose: "you", compare: { op: "gte", value: 2 } },
      effects: [
        { affects: "self", op: { kind: "modifyMight", amount: 1 }, duration: "whileSourceOnBoard" },
      ],
    },
  ]),
  // "I cost [2] less." plus a board passive.
  bargain: unitDef("bargain", [
    {
      id: "cheap",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", energy: -2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    { ...shieldHere, id: "bargainShield" },
  ]),
  // "You may play me from your trash." (works only in the trash, 366.1).
  undying: unitDef("undying", [
    {
      id: "fromTrash",
      kind: "passive",
      zone: "trash",
      effects: [
        {
          affects: "self",
          op: { kind: "permission", fromZone: "trash" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ]),
  // "Once each turn, friendly units here have [Shield]." (386.3)
  onceWarden: unitDef("onceWarden", [
    { ...shieldHere, id: "once", limit: { per: "turn", times: 1 } },
  ]),
  // "On your turns, your spells cost [1] less." (player scope + yourTurn limit).
  mentor: unitDef("mentor", [
    {
      id: "discount",
      kind: "passive",
      limit: { per: "yourTurn", times: 1 },
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "modifyCost", energy: -1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ]),
  // "I have +2 :rb_might:." and "I have [Assault]", two effects in printed order.
  brute: unitDef("brute", [
    {
      id: "big",
      kind: "passive",
      effects: [
        { affects: "self", op: { kind: "modifyMight", amount: 2 }, duration: "whileSourceOnBoard" },
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "assault" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ]),
};

function move(
  state: GameState,
  id: CardInstanceId,
  to: Parameters<typeof moveCard>[2],
): { state: GameState; id: CardInstanceId } {
  let moved = id;
  const next = produce(state, (draft) => {
    moved = moveCard(draft, id, to);
  });
  return { state: next, id: moved };
}

const toBf = (bf: number) => ({
  zone: "battlefield" as const,
  battlefield: bf,
  slot: "units" as const,
});
const ids = (state: GameState, list: readonly CardInstanceId[], defId: string) =>
  list.filter((id) => state.cards[id]!.defId === defId);

describe("passiveEffects: presence on the board (365.1, 359.2.a)", () => {
  it('"Friendly units here have [Shield]": allies at the same battlefield, not the Base nor enemies', () => {
    let state = buildState({
      p1: { base: ["warden", "a-unit-1", "a-unit-2"] },
      p2: { base: ["b-unit-1"] },
    });
    const [warden, ally, home] = state.players.p1.base as CardInstanceId[];
    const enemy = state.players.p2.base[0]!;
    state = move(state, warden!, toBf(0)).state;
    state = move(state, ally!, toBf(0)).state;
    state = move(state, enemy, toBf(0)).state;

    const shielded = (id: CardInstanceId, s = state) =>
      keywordsOf(s, DEFS, id, PROVIDERS).some((k) => k.id === "shield");
    expect(shielded(ally!)).toBe(true);
    expect(shielded(warden!)).toBe(true);
    expect(shielded(home!)).toBe(false);
    expect(shielded(enemy)).toBe(false);

    // The source leaves the board: the effect is gone.
    const gone = move(state, warden!, { zone: "trash", seat: "p1" }).state;
    expect(shielded(ally!, gone)).toBe(false);
    expect(passiveEffects(gone, DEFS)).toEqual([]);
  });

  it("a passive of a card in hand or in the trash does nothing by default (365.1)", () => {
    const state = buildState({ p1: { hand: ["warden"] } });
    expect(passiveEffects(state, DEFS)).toEqual([]);
  });
});

describe("passiveEffects: conditions (364.3.a)", () => {
  it('"while you have 2 or more cards in hand, I have +1 :rb_might:" follows the hand', () => {
    const one = buildState({ p1: { base: ["hoarder"], hand: ["a-unit-1"] } });
    const hoarder = ids(one, one.players.p1.base, "hoarder")[0]!;
    expect(resolveMight(one, DEFS, hoarder, PROVIDERS).effective).toBe(2);

    const two = buildState({ p1: { base: ["hoarder"], hand: ["a-unit-1", "a-unit-2"] } });
    const again = ids(two, two.players.p1.base, "hoarder")[0]!;
    expect(resolveMight(two, DEFS, again, PROVIDERS).effective).toBe(3);

    // Drawing down to one card switches it off again.
    const played = move(two, two.players.p1.hand[0]!, { zone: "trash", seat: "p1" }).state;
    expect(resolveMight(played, DEFS, again, PROVIDERS).effective).toBe(2);
  });
});

describe("passiveEffects: zones (366.1, 366.2.a)", () => {
  it('"I cost [2] less" is active in hand; a board passive of the same card is not', () => {
    const state = buildState({ p1: { hand: ["bargain"] } });
    const card = state.players.p1.hand[0]!;
    const effects = activeEffects(state, DEFS).filter((e) => e.sourceId === card);
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({
      target: card,
      op: { kind: "modifyCost", energy: -2 },
      layer: null,
    });
  });

  it("the self-cost passive works in the Champion Zone and on the chain, not on the board", () => {
    const inZone = buildState({ p1: { champion: "bargain" } });
    const champion = inZone.players.p1.championZone[0]!;
    expect(passiveEffects(inZone, DEFS).map((e) => e.op.kind)).toEqual(["modifyCost"]);

    const onBoard = move(inZone, champion, { zone: "base", seat: "p1" });
    const kinds = passiveEffects(onBoard.state, DEFS).map((e) => e.op.kind);
    expect(kinds).toEqual(["grantKeyword"]);
  });

  it('a passive with zone "trash" is active only while the card is in the trash', () => {
    const inHand = buildState({ p1: { hand: ["undying"] } });
    expect(passiveEffects(inHand, DEFS)).toEqual([]);

    const trashed = move(inHand, inHand.players.p1.hand[0]!, { zone: "trash", seat: "p1" });
    expect(passiveEffects(trashed.state, DEFS)).toEqual([
      expect.objectContaining({
        sourceId: trashed.id,
        target: trashed.id,
        op: { kind: "permission", fromZone: "trash" },
      }),
    ]);

    const onBoard = move(trashed.state, trashed.id, { zone: "base", seat: "p1" });
    expect(passiveEffects(onBoard.state, DEFS)).toEqual([]);
  });
});

describe('passiveEffects: "once each turn" (386.3)', () => {
  function setup() {
    const state = buildState({ p1: { base: ["onceWarden", "a-unit-1"] } });
    const [source, ally] = state.players.p1.base as CardInstanceId[];
    return { state, source: source!, ally: ally! };
  }

  it("leaves the list once applied and comes back on the next turn", () => {
    const { state, source, ally } = setup();
    expect(passiveEffects(state, DEFS).map((e) => e.target)).toEqual([source, ally]);

    const used = produce(state, (draft) => markAbilityUsed(draft, source, "once"));
    expect(used.abilityUses).toEqual({ [abilityUseKey(source, "once")]: 1 });
    expect(passiveEffects(used, DEFS)).toEqual([]);

    const next = applyIntent(used, { type: "endTurn", seat: "p1" }, DEFS).state;
    expect(next.turn.turnPlayer).toBe("p2");
    expect(next.abilityUses).toEqual({});
    expect(passiveEffects(next, DEFS).map((e) => e.target)).toEqual([source, ally]);
  });

  it('"N times" stays active until applied N times', () => {
    const defs = {
      ...DEFS,
      twice: unitDef("twice", [{ ...shieldHere, id: "twice", limit: { per: "turn", times: 2 } }]),
    };
    const state = buildState({ p1: { base: ["twice"] } });
    const source = state.players.p1.base[0]!;
    const once = produce(state, (draft) => markAbilityUsed(draft, source, "twice"));
    expect(passiveEffects(once, defs)).toHaveLength(1);
    const twice = produce(once, (draft) => markAbilityUsed(draft, source, "twice"));
    expect(passiveEffects(twice, defs)).toEqual([]);
  });

  it('"on each of your turns" works only on its controller\'s turns', () => {
    const mine = buildState({ p1: { base: ["mentor"] } });
    expect(passiveEffects(mine, DEFS)).toEqual([
      expect.objectContaining({
        target: "p1",
        op: { kind: "modifyCost", energy: -1 },
        layer: null,
      }),
    ]);
    const theirs = buildState({ p1: { base: ["mentor"] }, turnPlayer: "p2" });
    expect(passiveEffects(theirs, DEFS)).toEqual([]);
  });
});

describe("activeEffects: order and timestamps (482)", () => {
  function board() {
    let state = buildState({ p1: { base: ["a-unit-1"], hand: ["warden", "brute"] } });
    const [warden, brute] = state.players.p1.hand as CardInstanceId[];
    // The brute enters the board first, the warden after.
    const b = move(state, brute!, { zone: "base", seat: "p1" });
    const w = move(b.state, warden!, { zone: "base", seat: "p1" });
    state = w.state;
    return { state, brute: b.id, warden: w.id };
  }

  it("is stable between two calls (determinism)", () => {
    const { state } = board();
    const first = activeEffects(state, DEFS);
    expect(activeEffects(state, DEFS)).toEqual(first);
    expect(first.length).toBeGreaterThan(0);
  });

  it("orders passives by board entry, then printed order, after the stored effects", () => {
    const { state, brute, warden } = board();
    const effects = passiveEffects(state, DEFS);
    expect(effects.map((e) => [e.sourceId, e.op.kind])).toEqual([
      [brute, "modifyMight"],
      [brute, "grantKeyword"],
      [warden, "grantKeyword"],
      [warden, "grantKeyword"],
      [warden, "grantKeyword"],
    ]);
    expect(effects[0]!.timestamp).toBeLessThan(effects[2]!.timestamp);
    // Timestamps share the scale of stored effects: one added now comes later.
    const later = produce(state, (draft) => {
      addEffect(draft, DEFS, {
        sourceId: brute,
        target: brute,
        op: { kind: "modifyMight", amount: 1 },
        duration: "thisTurn",
      });
    });
    const all = activeEffects(later, DEFS);
    expect(all[0]!.id).toMatch(/^effect:/);
    expect(all[0]!.timestamp).toBeGreaterThan(Math.max(...effects.map((e) => e.timestamp)));
  });

  it("gives each effect a unique id", () => {
    const { state } = board();
    const effects = passiveEffects(state, DEFS);
    expect(new Set(effects.map((e) => e.id)).size).toBe(effects.length);
  });
});

describe("providers wiring (#24, #43)", () => {
  it("EFFECT_PROVIDERS holds passiveEffects and engineRules keeps it", () => {
    expect(EFFECT_PROVIDERS).toContain(passiveEffects);
    expect(DEFAULT_RULES.effectProviders).toEqual(EFFECT_PROVIDERS);
    const extra: EffectProvider = () => [];
    expect(engineRules({ effectProviders: [extra] }).effectProviders).toEqual([
      ...EFFECT_PROVIDERS,
      extra,
    ]);
    // Listing the built-in one again does not apply the passives twice.
    expect(engineRules({ effectProviders: [passiveEffects] }).effectProviders).toEqual(
      EFFECT_PROVIDERS,
    );
  });

  it("keywordsOf and resolveMight see a passive only through the providers", () => {
    const state = buildState({ p1: { base: ["brute"] } });
    const brute = state.players.p1.base[0]!;
    expect(resolveMight(state, DEFS, brute).effective).toBe(2);
    expect(resolveMight(state, DEFS, brute, PROVIDERS).effective).toBe(4);
    expect(keywordsOf(state, DEFS, brute)).toEqual([]);
    expect(keywordsOf(state, DEFS, brute, PROVIDERS)).toEqual([{ id: "assault", value: 1 }]);
  });

  it("a passive filter reading keywords does not recurse forever", () => {
    const defs = {
      ...DEFS,
      // "Friendly units with [Shield] have +1 :rb_might:."
      captain: unitDef("captain", [
        {
          id: "captain",
          kind: "passive",
          effects: [
            {
              affects: { type: "unit", controller: "friendly", keyword: "shield" },
              op: { kind: "modifyMight", amount: 1 },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ]),
    };
    const state = buildState({ p1: { base: ["captain", "warden"] } });
    expect(() => activeEffects(state, defs)).not.toThrow();
  });
});

describe("projected states", () => {
  it("skip the hidden cards, so Might and keywords still work on a projection", () => {
    const state = buildState({ p1: { base: ["brute"] }, p2: { hand: ["warden", "b-unit-1"] } });
    const brute = state.players.p1.base[0]!;
    const view = projectState(state, "p1");
    expect(resolveMight(view, DEFS, brute, PROVIDERS).effective).toBe(4);
    expect(keywordsOf(view, DEFS, brute, PROVIDERS)).toEqual([{ id: "assault", value: 1 }]);
  });
});

describe("inactive text (720–725, 135.4)", () => {
  it("isInactive is false for an unattached card", () => {
    const state = buildState({ p1: { base: ["warden"] } });
    expect(isInactive(state, state.players.p1.base[0]!)).toBe(false);
  });
});

describe("player scope", () => {
  it("rejects a layered op on a player as an engine bug", () => {
    const defs = {
      ...DEFS,
      broken: unitDef("broken", [
        {
          id: "bad",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: { kind: "modifyMight", amount: 1 },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ]),
    };
    const state = buildState({ p1: { base: ["broken"] } });
    expect(() => passiveEffects(state, defs)).toThrow(InternalEngineError);
  });

  it("validateScript rejects a layered op on a player", () => {
    const issues = validateScript({
      name: "Broken",
      abilities: [
        {
          id: "bad",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: { kind: "grantKeyword", keyword: { id: "shield" } },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    expect(issues).toEqual([
      { path: "abilities.0.effects.0.op", message: "grantKeyword cannot affect a player" },
    ]);
  });

  it("the script schema accepts { player } as what an effect affects", () => {
    const parsed = effectSpecSchema.safeParse({
      affects: { player: "opponent" },
      op: { kind: "modifyCost", energy: 1 },
      duration: "whileSourceOnBoard",
    });
    expect(parsed.success).toBe(true);
  });
});
