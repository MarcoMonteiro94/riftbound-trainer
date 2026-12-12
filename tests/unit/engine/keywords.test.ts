import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  InternalEngineError,
  KEYWORD_IDS,
  KEYWORDS,
  addEffect,
  cardInstanceId,
  engineRules,
  expireThisTurnEffects,
  getMight,
  hasKeyword,
  keywordValue,
  keywordsOf,
  matchesFilter,
  timingOf,
  type Ability,
  type CardDefinitionMap,
  type ContinuousEffect,
  type EffectProvider,
  type GameState,
  type KeywordId,
  type KeywordInstance,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
/** p1's unit in base in `makeState`. */
const UNIT = id("c5");
const SOURCE = id("c3");

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  plain: { ...BASE_DEFS.unit!, id: "plain", keywords: undefined },
  assault2: { ...BASE_DEFS.unit!, id: "assault2", keywords: [{ id: "assault", value: 2 }] },
  hunter: { ...BASE_DEFS.unit!, id: "hunter", keywords: [{ id: "hunt" }] },
  shielded: { ...BASE_DEFS.unit!, id: "shielded", keywords: [{ id: "shield", value: 1 }] },
  reactive: { ...BASE_DEFS.unit!, id: "reactive", keywords: [{ id: "reaction" }] },
  watcher: {
    ...BASE_DEFS.unit!,
    id: "watcher",
    keywords: [{ id: "vision" }, { id: "vision" }, { id: "tank" }, { id: "tank" }],
  },
};

function stateWith(defId: string): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[UNIT]!.defId = defId;
  });
}

type Change = { grant: KeywordInstance } | { remove: KeywordId };

/** Adds layer-3 effects on UNIT in order, each with a later timestamp. */
function withEffects(state: GameState, ...changes: Change[]): GameState {
  return produce(state, (draft) => {
    for (const change of changes) {
      addEffect(draft, DEFS, {
        sourceId: SOURCE,
        target: UNIT,
        op:
          "grant" in change
            ? { kind: "grantKeyword", keyword: change.grant }
            : { kind: "removeKeyword", keyword: change.remove },
        duration: "thisTurn",
      });
    }
  });
}

describe("KEYWORDS registry", () => {
  it("covers exactly the KeywordId of the DSL (#40)", () => {
    expect(Object.keys(KEYWORDS).sort()).toEqual([...KEYWORD_IDS].sort());
    expect(Object.keys(KEYWORDS)).toHaveLength(28);
  });

  it("follows the stacking rules the keywords cite", () => {
    const by = (stacking: string) =>
      KEYWORD_IDS.filter((kw) => KEYWORDS[kw].stacking === stacking).sort();
    expect(by("sum")).toEqual(["assault", "deflect", "disarm", "hunt", "shield"]);
    for (const kw of [
      "accelerate",
      "ganking",
      "hidden",
      "tank",
      "temporary",
      "ambush",
      "backline",
      "deploy",
      "quickDraw",
    ] as const) {
      expect(KEYWORDS[kw].stacking).toBe("redundant");
    }
    for (const kw of ["deathknell", "vision", "showOff", "equip", "empower"] as const) {
      expect(KEYWORDS[kw].stacking).toBe("separate");
    }
  });

  it("gives each keyword its class", () => {
    expect(KEYWORDS.action.class).toBe("permissive");
    expect(KEYWORDS.reaction.class).toBe("permissive");
    expect(KEYWORDS.assault.class).toBe("passive");
    expect(KEYWORDS.deathknell.class).toBe("triggered");
    expect(KEYWORDS.equip.class).toBe("activated");
    expect(KEYWORDS.repeat.class).toBe("optionalAdditionalCost");
    expect(KEYWORDS.legion.class).toBe("dependent");
    expect(KEYWORDS.hidden.class).toBe("prerequisite");
    expect(KEYWORDS.deploy.class).toBe("mixed");
    expect(KEYWORDS.unique.class).toBe("deck");
  });
});

describe("keywordsOf / hasKeyword / keywordValue (801.3, 479.3)", () => {
  it("[Assault 2] printed and a granted [Assault] give Assault 3 (807.2)", () => {
    const state = withEffects(stateWith("assault2"), { grant: { id: "assault" } });
    expect(keywordValue(state, DEFS, UNIT, "assault")).toBe(3);
    expect(keywordsOf(state, DEFS, UNIT, [])).toEqual([{ id: "assault", value: 3 }]);
  });

  it("two grants of Tank give a single Tank (815.2)", () => {
    const state = withEffects(
      stateWith("plain"),
      { grant: { id: "tank" } },
      { grant: { id: "tank" } },
    );
    expect(keywordsOf(state, DEFS, UNIT).filter((kw) => kw.id === "tank")).toHaveLength(1);
    expect(hasKeyword(state, DEFS, UNIT, "tank")).toBe(true);
  });

  it("removing Shield after a grant of Shield leaves no Shield (latest wins, 482)", () => {
    const state = withEffects(
      stateWith("shielded"),
      { grant: { id: "shield", value: 2 } },
      { remove: "shield" },
    );
    expect(hasKeyword(state, DEFS, UNIT, "shield")).toBe(false);
    expect(keywordValue(state, DEFS, UNIT, "shield")).toBe(0);
  });

  it("a grant after a removal brings the keyword back", () => {
    const state = withEffects(
      stateWith("shielded"),
      { remove: "shield" },
      { grant: { id: "shield" } },
    );
    expect(keywordValue(state, DEFS, UNIT, "shield")).toBe(1);
  });

  it("Hunt without a number is Hunt 1 (823.1.c.2)", () => {
    const state = stateWith("hunter");
    expect(keywordValue(state, DEFS, UNIT, "hunt")).toBe(1);
    const more = withEffects(state, { grant: { id: "hunt", value: 2 } });
    expect(keywordValue(more, DEFS, UNIT, "hunt")).toBe(3);
  });

  it("keeps every Vision (817.2) and one Tank", () => {
    const kws = keywordsOf(stateWith("watcher"), DEFS, UNIT);
    expect(kws.map((kw) => kw.id)).toEqual(["vision", "vision", "tank"]);
  });

  it("a keyword it does not have is worth 0", () => {
    expect(keywordValue(stateWith("plain"), DEFS, UNIT, "assault")).toBe(0);
    expect(hasKeyword(stateWith("plain"), DEFS, UNIT, "assault")).toBe(false);
  });

  it("asking the value of a non-summing keyword is an engine bug", () => {
    expect(() => keywordValue(stateWith("plain"), DEFS, UNIT, "tank")).toThrow(InternalEngineError);
  });

  it("grants end with their duration", () => {
    const granted = withEffects(stateWith("plain"), { grant: { id: "tank" } });
    const expired = produce(granted, (draft) => {
      expireThisTurnEffects(draft);
    });
    expect(hasKeyword(expired, DEFS, UNIT, "tank")).toBe(false);
  });

  it("reads grants from effect providers (passives) too", () => {
    const provider: EffectProvider = () => [
      {
        id: "passive:tank",
        timestamp: 0,
        sourceId: SOURCE,
        target: UNIT,
        layer: 3,
        op: { kind: "grantKeyword", keyword: { id: "tank" } },
        duration: "permanent",
      } satisfies ContinuousEffect,
    ];
    expect(hasKeyword(stateWith("plain"), DEFS, UNIT, "tank", [provider])).toBe(true);
  });

  it("layer-3 effects do not change Might", () => {
    const state = withEffects(stateWith("assault2"), { grant: { id: "assault", value: 5 } });
    expect(getMight(state, DEFS, UNIT)).toBe(DEFS.assault2!.might);
  });

  it("a filter by keyword sees granted keywords (evaluator)", () => {
    const state = withEffects(stateWith("plain"), { grant: { id: "tank" } });
    const ctx = {
      defs: DEFS,
      rules: DEFAULT_RULES,
      source: null,
      controller: "p1" as const,
      bindings: {},
    };
    expect(matchesFilter(state, UNIT, { keyword: "tank" }, ctx)).toBe(true);
    expect(matchesFilter(stateWith("plain"), UNIT, { keyword: "tank" }, ctx)).toBe(false);
    const removed = withEffects(stateWith("shielded"), { remove: "shield" });
    expect(matchesFilter(removed, UNIT, { keyword: "shield" }, ctx)).toBe(false);
  });

  it("a filter by keyword sees grants from the rules' providers", () => {
    const provider: EffectProvider = () => [
      {
        id: "passive:tank",
        timestamp: 0,
        sourceId: SOURCE,
        target: UNIT,
        layer: 3,
        op: { kind: "grantKeyword", keyword: { id: "tank" } },
        duration: "permanent",
      },
    ];
    const ctx = {
      defs: DEFS,
      rules: engineRules({ effectProviders: [provider] }),
      source: null,
      controller: "p1" as const,
      bindings: {},
    };
    expect(matchesFilter(stateWith("plain"), UNIT, { keyword: "tank" }, ctx)).toBe(true);
  });
});

describe("timingOf (806, 813)", () => {
  it("a card without keywords is normal", () => {
    expect(timingOf(stateWith("plain"), DEFS, UNIT)).toBe("normal");
  });

  it("a card with printed Reaction is reaction", () => {
    expect(timingOf(stateWith("reactive"), DEFS, UNIT)).toBe("reaction");
  });

  it("a card granted Action by an effect is action (806.4)", () => {
    const state = withEffects(stateWith("plain"), { grant: { id: "action" } });
    expect(timingOf(state, DEFS, UNIT)).toBe("action");
  });

  it("with both Action and Reaction it is reaction (813.2)", () => {
    const state = withEffects(stateWith("reactive"), { grant: { id: "action" } });
    expect(timingOf(state, DEFS, UNIT)).toBe("reaction");
  });

  it("Quick-Draw gives Reaction (819.1.b)", () => {
    const state = withEffects(stateWith("plain"), { grant: { id: "quickDraw" } });
    expect(timingOf(state, DEFS, UNIT)).toBe("reaction");
  });

  it("reads an ability's own keywords", () => {
    const ability = { kind: "activated", keywords: [{ id: "reaction" }] } as unknown as Ability;
    expect(timingOf(stateWith("plain"), DEFS, ability)).toBe("reaction");
    const plain = { kind: "activated" } as unknown as Ability;
    expect(timingOf(stateWith("plain"), DEFS, plain)).toBe("normal");
  });
});
