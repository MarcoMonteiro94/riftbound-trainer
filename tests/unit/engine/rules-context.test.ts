import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  applyIntent,
  BATTLEFIELD_CHOICES,
  cardInstanceId,
  createGame,
  DECISION_KINDS,
  DEFAULT_RULES,
  DEFAULT_SCORING_RULES,
  DEFAULT_SHOWDOWN_RULES,
  engineRules,
  hashState,
  InternalEngineError,
  legalIntents,
  PLAY_SPELL,
  REPLACEMENT_KINDS,
  replay,
  RULE_REPLACEMENTS,
  requestDecision,
  runTasks,
  SEATS,
  START_COMBAT,
  START_SHOWDOWN,
  type CardDefinitionMap,
  type CardInstanceId,
  type DecisionKind,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type ReplacementKind,
  type Seat,
  type SpellResolver,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  spell: {
    id: "spell",
    name: "Plain Spell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

/** A fake spell effect: the caster scores a point, so the state shows it ran. */
const markingResolver: SpellResolver = (draft, item) => {
  draft.players[item.controller].points += 1;
};
const MARKING = engineRules({ resolveSpell: markingResolver });

function withSpell(state: GameState, seat: Seat): { state: GameState; id: CardInstanceId } {
  let id = cardInstanceId("");
  const next = produce(state, (draft: Draft<GameState>) => {
    id = cardInstanceId(`c${draft.nextInstance}`);
    draft.nextInstance += 1;
    draft.cards[id] = {
      id,
      defId: "spell",
      owner: seat,
      controller: seat,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    draft.players[seat].hand.push(id);
  });
  return { state: next, id };
}

/** p1 plays the spell and both players pass, so it resolves under `rules`. */
function castAndResolve(rules?: EngineRules): GameState {
  const { state, id } = withSpell(makeState(), "p1");
  let s = applyIntent(state, { type: "playCard", seat: "p1", cardId: id }, DEFS, rules).state;
  s = applyIntent(s, { type: "passPriority", seat: "p1" }, DEFS, rules).state;
  return applyIntent(s, { type: "passPriority", seat: "p2" }, DEFS, rules).state;
}

describe("EngineRules through the context (#47)", () => {
  it("runs the spell resolver of each call's own rules, with no leak between calls", () => {
    const before = makeState().players.p1.points;
    const viaDefault = castAndResolve();
    const viaMarking = castAndResolve(MARKING);
    const defaultAgain = castAndResolve(DEFAULT_RULES);

    expect(viaMarking.players.p1.points).toBe(before + 1);
    expect(viaDefault.players.p1.points).toBe(before);
    expect(defaultAgain).toEqual(viaDefault);
    expect(hashState(defaultAgain)).toBe(hashState(viaDefault));
    expect(hashState(viaMarking)).not.toBe(hashState(viaDefault));
  });

  it("keeps the default: a spell without script has no effect and goes to the Trash (359.3.d)", () => {
    const resolved = castAndResolve();
    expect(resolved.chain.items).toEqual([]);
    const trashed = resolved.players.p1.trash.find((id) => resolved.cards[id]!.defId === "spell");
    expect(trashed).toBeDefined();
  });

  it("engineRules adds item types to the built-in ones and refuses to replace a built-in", () => {
    const rules = engineRules({ itemTypes: { fake: { resolve: () => {} } } });
    expect(Object.keys(rules.itemTypes)).toEqual(expect.arrayContaining([PLAY_SPELL, "fake"]));
    expect(Object.hasOwn(DEFAULT_RULES.itemTypes, "fake")).toBe(false);
    expect(() => engineRules({ itemTypes: { [PLAY_SPELL]: { resolve: () => {} } } })).toThrow(
      InternalEngineError,
    );
  });

  it("the default rules are frozen", () => {
    expect(Object.isFrozen(DEFAULT_RULES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_RULES.itemTypes)).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  Decisions and replacements through the context (#79)            */
/* ---------------------------------------------------------------- */

/** A fake decision kind: the answer is one of the options; the decider scores a point. */
const fakePick: DecisionKind<string> = {
  answerSchema: z.string(),
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  resume: (draft, _answer, { decision }) => {
    draft.players[decision.seat].points += 1;
  },
};
const PICKING = engineRules({ decisionKinds: { fakePick: fakePick as DecisionKind } });

/** A replacement kind that turns every draw into nothing (370.1.a.1). */
const skipDraws: ReplacementKind = {
  applies: (event) => event.kind === "takeFromMainDeck" && event.to === "hand",
  replace: () => [],
};
const SKIPPING = engineRules({ replacementKinds: { "test:skipDraw": skipDraws } });

/** A replacement kind that recalls a unit instead of killing it. */
const recallInstead: ReplacementKind = {
  applies: (event) => event.kind === "kill",
  replace: (event) => (event.kind === "kill" ? [{ kind: "recall", card: event.unit }] : [event]),
};
const RECALLING = engineRules({ replacementKinds: { "test:recallInstead": recallInstead } });

function withReplacement(state: GameState, kind: string): GameState {
  return {
    ...state,
    replacements: [{ id: kind, kind, timestamp: 1, sourceId: null, controller: "p1" }],
  };
}

/** p1 asked to pick "a" or "b", under `rules`. */
function asked(rules: EngineRules): GameState {
  return produce(makeState(), (draft) => {
    requestDecision(draft, "p1", "fakePick", ["a", "b"], { defs: DEFS, events: [], rules });
  });
}

describe("decision kinds in EngineRules (#79)", () => {
  it("DECISION_KINDS are the built-in kinds of the default rules", () => {
    expect(DEFAULT_RULES.decisionKinds).toBe(DECISION_KINDS);
    expect(Object.keys(DECISION_KINDS).sort()).toEqual([
      "assignCombatDamage",
      "chooseBattlefield",
      "chooseCostComponent",
      "chooseLocation",
      "chooseMode",
      "chooseName",
      "chooseNumber",
      "chooseObjects",
      "chooseOption",
      "choosePlayer",
      "chooseTopOrBottom",
      "distribute",
      "orderItems",
      "yesNo",
    ]);
    expect(PICKING.decisionKinds.chooseBattlefield).toBe(DECISION_KINDS.chooseBattlefield);
    expect(Object.hasOwn(DEFAULT_RULES.decisionKinds, "fakePick")).toBe(false);
  });

  it("requestDecision reads the kind from the context's rules, with no leak between calls", () => {
    expect(asked(PICKING).pendingDecision).toMatchObject({ kind: "fakePick", seat: "p1" });
    expect(() => asked(DEFAULT_RULES)).toThrow(InternalEngineError);
    expect(asked(PICKING).pendingDecision).toMatchObject({ kind: "fakePick" });
  });

  it("decide continues with the kind of its own call's rules", () => {
    const state = asked(PICKING);
    const answer: IntentInput = {
      type: "decide",
      seat: "p1",
      decisionId: state.pendingDecision!.id,
      answer: "b",
    };
    const before = state.players.p1.points;
    const next = applyIntent(state, answer, DEFS, PICKING).state;
    expect(next.pendingDecision).toBeNull();
    expect(next.players.p1.points).toBe(before + 1);
    // Under rules without the kind the pending decision is an engine bug.
    expect(() => applyIntent(state, answer, DEFS)).toThrow(InternalEngineError);
  });

  it("chooseBattlefield continues with the battlefield choice of the context's rules", () => {
    const chosen: CardInstanceId[] = [];
    const rules = engineRules({
      battlefieldChoices: { "test:choice": (_draft, bf) => void chosen.push(bf) },
    });
    const ask = (r: EngineRules) =>
      produce(makeState(), (draft) => {
        const bf = draft.battlefields[0]!.card;
        const ctx = { defs: DEFS, events: [] as GameEvent[], rules: r };
        // One option: the engine answers at once and resumes.
        requestDecision(draft, "p1", "chooseBattlefield", [bf], ctx, { purpose: "test:choice" });
      });
    ask(rules);
    expect(chosen).toEqual([makeState().battlefields[0]!.card]);
    expect(() => ask(DEFAULT_RULES)).toThrow(InternalEngineError);
    expect(chosen).toHaveLength(1);
  });

  it("the built-in battlefield choices start a Showdown and a Combat", () => {
    expect(DEFAULT_RULES.battlefieldChoices).toBe(BATTLEFIELD_CHOICES);
    expect(Object.keys(BATTLEFIELD_CHOICES).sort()).toEqual([START_COMBAT, START_SHOWDOWN].sort());
  });
});

describe("replacement kinds in EngineRules (#79)", () => {
  it("REPLACEMENT_KINDS are the built-in kinds of the default rules", () => {
    expect(DEFAULT_RULES.replacementKinds).toBe(REPLACEMENT_KINDS);
    expect(Object.keys(REPLACEMENT_KINDS)).toEqual(["rule:burnOut", "prevent", "script"]);
    expect(SKIPPING.replacementKinds["rule:burnOut"]).toBe(REPLACEMENT_KINDS["rule:burnOut"]);
  });

  it("a draw in the turn walk uses the replacement kinds of the call's rules", () => {
    const state = withReplacement(makeState(), "test:skipDraw");
    const endTurn: IntentInput = { type: "endTurn", seat: "p1" };
    const p2Hand = state.players.p2.hand;
    const skipped = applyIntent(state, endTurn, DEFS, SKIPPING).state;
    expect(skipped.turn).toMatchObject({ turnPlayer: "p2", phase: "main" });
    expect(skipped.players.p2.hand).toEqual(p2Hand);
    // Without the kind in the rules the effect in the state is an engine bug.
    expect(() => applyIntent(state, endTurn, DEFS)).toThrow(InternalEngineError);
  });

  it("runTasks passes its rules to the kills of the Cleanup", () => {
    const lethal = produce(withReplacement(makeState(), "test:recallInstead"), (draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(cardInstanceId("c8"));
      draft.cards[cardInstanceId("c8")]!.damage = 3;
      draft.pendingTasks.push({ kind: "cleanup", special: null, reasons: ["statusChange"] });
    });
    const recalled = produce(lethal, (draft) => {
      runTasks(draft, { defs: DEFS, rules: RECALLING });
    });
    expect(recalled.players.p2.base).toEqual([cardInstanceId("c8")]);
    expect(recalled.players.p2.trash).toEqual([]);
    expect(() =>
      produce(lethal, (draft) => {
        runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
      }),
    ).toThrow(InternalEngineError);
  });
});

describe("Showdown and Score hooks in EngineRules (#79)", () => {
  it("the defaults are frozen no-ops", () => {
    expect(DEFAULT_RULES.showdown).toBe(DEFAULT_SHOWDOWN_RULES);
    expect(DEFAULT_RULES.scoring).toBe(DEFAULT_SCORING_RULES);
    expect(Object.isFrozen(DEFAULT_SHOWDOWN_RULES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SCORING_RULES)).toBe(true);
  });

  it("a Showdown and the Conquer that ends it call the hooks of the call's rules", () => {
    const calls: string[] = [];
    const rules = engineRules({
      showdown: { start: () => void calls.push("showdownStart") },
      scoring: { conquer: () => void calls.push("conquer") },
    });
    const state = makeState();
    const move: IntentInput = {
      type: "standardMove",
      seat: "p1",
      unitIds: ["c5"],
      destination: { kind: "battlefield", id: state.battlefields[0]!.card },
    };
    let s = applyIntent(state, move, DEFS, rules).state;
    expect(calls).toEqual(["showdownStart"]);
    s = applyIntent(s, { type: "passFocus", seat: "p1" }, DEFS, rules).state;
    s = applyIntent(s, { type: "passFocus", seat: "p2" }, DEFS, rules).state;
    expect(s.showdown).toBeNull();
    expect(calls).toEqual(["showdownStart", "conquer"]);

    // The same game under the default rules calls none of them.
    calls.length = 0;
    let d = applyIntent(state, move, DEFS).state;
    d = applyIntent(d, { type: "passFocus", seat: "p1" }, DEFS).state;
    d = applyIntent(d, { type: "passFocus", seat: "p2" }, DEFS).state;
    expect(calls).toEqual([]);
    expect(hashState(d)).toBe(hashState(s));
  });

  it("the Scoring Step Holds through the hook of the call's rules", () => {
    const holds: Seat[] = [];
    const rules = engineRules({ scoring: { hold: (_draft, seat) => void holds.push(seat) } });
    // p2 controls the battlefield with a unit there, so its Scoring Step Holds it (471.2).
    const state = produce(makeState(), (draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(cardInstanceId("c8"));
      draft.battlefields[0]!.controller = "p2";
    });
    const endTurn: IntentInput = { type: "endTurn", seat: "p1" };
    const held = applyIntent(state, endTurn, DEFS, rules).state;
    expect(held.turn.turnPlayer).toBe("p2");
    expect(holds).toEqual(["p2"]);
    const plain = applyIntent(state, endTurn, DEFS).state;
    expect(holds).toEqual(["p2"]);
    expect(hashState(plain)).toBe(hashState(held));
  });
});

describe("engineRules for the #79 registries", () => {
  it("adds kinds and choices to the built-in ones and refuses to replace a built-in", () => {
    expect(() =>
      engineRules({ decisionKinds: { chooseBattlefield: fakePick as DecisionKind } }),
    ).toThrow(InternalEngineError);
    expect(() => engineRules({ replacementKinds: { "rule:burnOut": skipDraws } })).toThrow(
      InternalEngineError,
    );
    expect(() => engineRules({ battlefieldChoices: { [START_SHOWDOWN]: () => {} } })).toThrow(
      InternalEngineError,
    );
  });

  it("freezes every table and hook object", () => {
    const rules = engineRules({ decisionKinds: { fakePick: fakePick as DecisionKind } });
    for (const part of [
      rules,
      rules.decisionKinds,
      rules.battlefieldChoices,
      rules.replacementKinds,
      rules.showdown,
      rules.scoring,
      DEFAULT_RULES.decisionKinds,
      DEFAULT_RULES.battlefieldChoices,
      DEFAULT_RULES.replacementKinds,
      DECISION_KINDS.chooseBattlefield,
      DECISION_KINDS.assignCombatDamage,
      REPLACEMENT_KINDS["rule:burnOut"],
      RULE_REPLACEMENTS,
      RULE_REPLACEMENTS[0],
    ]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });
});

/* ---------------------------------------------------------------- */
/*  Replay with spells                                              */
/* ---------------------------------------------------------------- */

/** Prefer casting spells, then passing so they resolve; otherwise any legal intent. */
function recordSpellLog(seed: number, steps = 60): IntentInput[] {
  let state = createGame(duelConfig(seed), DECK_DEFS);
  const log: IntentInput[] = [];
  const isSpell = (intent: IntentInput) =>
    intent.type === "playCard" &&
    DECK_DEFS[state.cards[cardInstanceId(intent.cardId)]!.defId]?.type === "spell";
  for (let i = 0; i < steps && state.status.kind !== "finished"; i++) {
    const options = SEATS.flatMap((seat) =>
      legalIntents(state, seat, DECK_DEFS).filter((intent) => intent.type !== "concede"),
    );
    const intent =
      options.find(isSpell) ?? options.find((o) => o.type === "passPriority") ?? options[0];
    if (!intent) break;
    log.push(intent);
    state = applyIntent(state, intent, DECK_DEFS).state;
  }
  return log;
}

describe("replay of a log with spells (#47)", () => {
  const config = duelConfig(4747);
  const log = recordSpellLog(4747);

  it("records spells that resolve", () => {
    const { state } = replay(config, log, DECK_DEFS);
    const spellsInTrash = SEATS.flatMap((seat) => state.players[seat].trash).filter(
      (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "spell",
    );
    expect(spellsInTrash.length).toBeGreaterThan(0);
  });

  it("is deterministic under rules that carry extra kinds, hooks and choices (#79)", () => {
    const extra = engineRules({
      decisionKinds: { fakePick: fakePick as DecisionKind },
      replacementKinds: { "test:skipDraw": skipDraws },
      battlefieldChoices: { "test:choice": () => {} },
      showdown: { start: () => {} },
      scoring: { conquer: () => {}, hold: () => {} },
    });
    const first = hashState(replay(config, log, DECK_DEFS).state);
    const viaExtra = hashState(replay(config, log, DECK_DEFS, extra).state);
    const viaExtraAgain = hashState(replay(config, log, DECK_DEFS, extra).state);
    expect(viaExtra).toBe(viaExtraAgain);
    // Unused kinds change nothing: same seed + intents = same hash.
    expect(viaExtra).toBe(first);
  });

  it("gives the same hash before and after a replay under other rules", () => {
    const first = hashState(replay(config, log, DECK_DEFS).state);
    const marked = hashState(replay(config, log, DECK_DEFS, MARKING).state);
    const again = hashState(replay(config, log, DECK_DEFS).state);
    expect(marked).not.toBe(first);
    expect(again).toBe(first);
  });
});

/* ---------------------------------------------------------------- */
/*  No module-level registries in the engine                        */
/* ---------------------------------------------------------------- */

const ENGINE_DIR = join(process.cwd(), "src/lib/sim/engine");

function engineSources(dir = ENGINE_DIR): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return engineSources(path);
    if (!entry.name.endsWith(".ts")) return [];
    return [{ file: path.slice(ENGINE_DIR.length + 1), text: readFileSync(path, "utf8") }];
  });
}

/**
 * Module-level mutable state makes `applyIntent` depend on import order and
 * on earlier tests. Registries go in `EngineRules` (or a frozen `const` table).
 * No exception is left (#79): a new registry goes in the context.
 */
const KNOWN_REGISTRIES = new Set<string>();

/** `const NAME` with an optional type annotation (which may contain `=>`), up to its `=`. */
const CONST_DECL = String.raw`^(?:export\s+)?const\s+\w+(?:\s*:(?:[^=]|=>)+)?\s*=\s*`;
const REGISTRY_PATTERNS = [
  /^(?:export\s+)?(?:let|var)\s/,
  // An empty collection to fill at runtime; a Map/Set of fixed values is a table.
  new RegExp(CONST_DECL + String.raw`new\s+(?:Map|Set|WeakMap|WeakSet)(?:<.*>)?\(\s*\)`),
  new RegExp(CONST_DECL + String.raw`(?:\{\s*\}|\[\s*\]|Object\.create\(null\))`),
  /^export\s+function\s+register[A-Z]\w*\s*[<(]/,
];

/** The top-level lines of `text` that look like a mutable registry. */
function registryLines(text: string): string[] {
  return text.split("\n").filter((line) => REGISTRY_PATTERNS.some((re) => re.test(line)));
}

describe("engine purity: no module-level registry (#47)", () => {
  const sources = engineSources();

  it("finds the engine sources", () => {
    expect(sources.map((s) => s.file)).toContain("chain.ts");
  });

  it.each(sources.map((s) => [s.file, s.text] as const))(
    "%s has no module-level let/var, empty collection or register function",
    (file, text) => {
      if (KNOWN_REGISTRIES.has(file)) return;
      expect(registryLines(text)).toEqual([]);
    },
  );

  it("the check catches the usual shapes of a registry", () => {
    const registries = [
      "let resolver: SpellResolver | null = null;",
      "export var handlers = [];",
      "const REGISTRY = new Map<string, Handler>();",
      "export const H = new Set<string>();",
      "const H = {};",
      "const H: Record<string, (d: Draft) => void> = {};",
      "const H = {} as Record<string, Handler>;",
      "const H: Handler[] = [];",
      "const H = Object.create(null);",
      "export function registerThing(type: string, handler: Handler): () => void {",
    ];
    for (const line of registries) expect(registryLines(line)).toEqual([line]);
    const tables = [
      "const OWNER_ONLY: ReadonlySet<ZoneName> = new Set([",
      "export const PLAY_ITEM_TYPES: Readonly<Record<string, H>> = Object.freeze({",
      "  let local = 0;",
    ];
    for (const line of tables) expect(registryLines(line)).toEqual([]);
  });

  it("has no registerSpellResolver or registerChainItemType", () => {
    for (const { text } of sources) {
      expect(text).not.toMatch(/registerSpellResolver|registerChainItemType/);
    }
  });

  it("has an empty allowlist (#79)", () => {
    expect([...KNOWN_REGISTRIES]).toEqual([]);
  });

  it("has no register function or mutable hook object left from F2 (#79)", () => {
    for (const { text } of sources) {
      expect(text).not.toMatch(
        /registerDecisionKind|registerReplacementKind|registerBattlefieldChoice|SHOWDOWN_HOOKS|SCORE_HOOKS/,
      );
    }
  });
});
