import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  createGame,
  DEFAULT_RULES,
  engineRules,
  hashState,
  InternalEngineError,
  legalIntents,
  PLAY_SPELL,
  replay,
  SEATS,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Seat,
  type SpellResolver,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";
import { DECK_DEFS, duelConfig } from "./fixtures/decks";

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
 * Known exceptions, to move into `EngineRules` in a follow-up: the runtime
 * registries of F2 in `decisions.ts` (#23) and `replacement.ts` (#25). Do not
 * add to this list: a new registry goes in the context.
 */
const KNOWN_REGISTRIES = new Set(["decisions.ts", "replacement.ts"]);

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
});
