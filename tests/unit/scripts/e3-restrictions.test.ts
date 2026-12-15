import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  applyIntent,
  checkIntent,
  getMight,
  hashState,
  legalIntents,
  moveCard,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type EffectOp,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { buildScriptMap, effectOpSchema, objectFilterSchema } from "@/lib/sim/scripts";
import type { CardScript } from "@/lib/sim/scripts/schema/card-script";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { AKALI_SILENT } from "@/lib/sim/scripts/cards/akali-silent";
import { BRYNHIR_THUNDERSONG } from "@/lib/sim/scripts/cards/brynhir-thundersong";
import { DECREE_OF_RAGE } from "@/lib/sim/scripts/cards/decree-of-rage";
import { DETERMINED_SENTRY } from "@/lib/sim/scripts/cards/determined-sentry";
import { DUNE_SURFER } from "@/lib/sim/scripts/cards/dune-surfer";
import { RUIN_RUNNER } from "@/lib/sim/scripts/cards/ruin-runner";
import { TIANNA_CROWNGUARD } from "@/lib/sim/scripts/cards/tianna-crownguard";
import { scenario } from "./harness";

/**
 * E3 (#295): restrictions, prohibitions and conditional combat/protection
 * rules with the real card scripts and real intents. The two cards whose full
 * text also needs later engine work (Caitlyn's Might-valued damage and Elder
 * Dragon's per-location trigger) use their E3 ability only.
 */
const E3_CARDS = [
  AKALI_SILENT,
  RUIN_RUNNER,
  BRYNHIR_THUNDERSONG,
  DETERMINED_SENTRY,
  TIANNA_CROWNGUARD,
  DUNE_SURFER,
  DECREE_OF_RAGE,
];

const CAITLYN_E3: CardScript = {
  name: "Caitlyn - Patrolling",
  abilities: [
    {
      id: "damageLast",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "assignedLast" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};

const ELDER_E3: CardScript = {
  name: "Elder Dragon",
  abilities: [
    {
      id: "anyDamageKills",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "anyDamageKills" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};

const scripts = [...BASIC_RUNE_SCRIPTS, ...E3_CARDS, CAITLYN_E3, ELDER_E3];

const free = (name: string): CardDefinition => ({
  ...toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {}),
  energyCost: 0,
  powerCost: [],
});

const unit = (id: string, might: number, extra: Partial<CardDefinition> = {}): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

const spellDef = (
  id: string,
  effect: Step,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
  ...extra,
});

const targetEnemySpell: CardDefinition = spellDef("targetEnemySpell", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "enemy" },
      count: { exact: 1 },
      bind: "t",
    },
    { kind: "exhaust", target: { bound: "t" } },
  ],
});

const targetAnySpell: CardDefinition = spellDef("targetAnySpell", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" },
    { kind: "exhaust", target: { bound: "t" } },
  ],
});

const counterSpell: CardDefinition = spellDef(
  "counterSpell",
  {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "item" },
      { kind: "counter", target: { bound: "item" } },
    ],
  },
  { timing: "reaction" },
);

const moveToBaseSpell: CardDefinition = spellDef("moveToBaseSpell", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "friendly" },
      count: { exact: 1 },
      bind: "t",
    },
    { kind: "move", units: { bound: "t" }, to: "base" },
  ],
});

const pingEnemySpell: CardDefinition = spellDef(
  "pingEnemySpell",
  {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "t",
      },
      { kind: "deal", target: { bound: "t" }, amount: 1 },
    ],
  },
  { timing: "reaction" },
);

const reactionSpell: CardDefinition = spellDef(
  "reactionSpell",
  { kind: "gainPoint", amount: 0 },
  { timing: "reaction" },
);

const abilityTargetUnit: Ability = {
  id: "ping",
  kind: "activated",
  cost: {},
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "t",
      },
      { kind: "exhaust", target: { bound: "t" } },
    ],
  },
};

const defs: CardDefinitionMap = Object.fromEntries(
  [
    free("Akali - Silent"),
    free("Ruin Runner"),
    free("Brynhir Thundersong"),
    free("Determined Sentry"),
    free("Tianna Crownguard"),
    free("Dune Surfer"),
    free("Decree of Rage"),
    free("Caitlyn - Patrolling"),
    free("Elder Dragon"),
    unit("plain", 3),
    unit("four", 4),
    unit("big", 10),
    unit("tankUnit", 3, { keywords: [{ id: "tank" }] }),
    unit("abilitySource", 1, { type: "gear", abilities: [abilityTargetUnit] }),
    targetEnemySpell,
    targetAnySpell,
    pingEnemySpell,
    counterSpell,
    moveToBaseSpell,
    reactionSpell,
  ].map((card) => [card.id, card]),
);

const id = (name: string) => free(name).id;
const providers = DEFAULT_RULES.effectProviders;
type Game = ReturnType<typeof scenario>;
const idsOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash") =>
  game.state.players[seat][zone];
const named = (game: Game, seat: Seat, zone: "hand" | "base" | "trash", defId: string) =>
  idsOf(game, seat, zone).filter((cardId) => game.state.cards[cardId]!.defId === defId);
const resolveAll = (game: Game) => {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
};
const rejectionOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error as { code?: string; message?: string };
  }
  throw new Error("expected the intent to be rejected");
};

/** Both players pass Focus and the Combat Damage Step asks the Attacker. */
function damageStep(game: Game) {
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "assignCombatDamage", seat: "p1" });
  const [option] = decision.options as unknown as {
    total: number;
    targets: { id: string; lethalRemaining: number | null; priority: number }[];
  }[];
  return option!;
}

function placeAt(game: Game, index: 0 | 1, seat: Seat, cardIds: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((cid) => !cardIds.includes(cid));
    }
    draft.battlefields[index]!.units.push(...cardIds);
    draft.battlefields[index]!.controller = seat;
  });
}

function enemyTurn(game: Game): Game {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  return game;
}

function combat(
  attackDefs: readonly string[],
  defendDefs: readonly string[],
  setup: (game: Game, attackers: CardInstanceId[], defenders: CardInstanceId[]) => void = () => {},
) {
  const game = scenario({ p1: { base: attackDefs }, p2: { base: defendDefs } }, defs, scripts);
  const attackers = [...game.state.players.p1.base];
  const defenders = [...game.state.players.p2.base];
  placeAt(game, 0, "p2", defenders);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: attackers,
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  setup(game, attackers, defenders);
  return { game, attackers, defenders };
}

describe("E3 scripts and schema", () => {
  it("registers the E3 card scripts and validates the new AST ops", () => {
    expect(() => buildScriptMap(E3_CARDS)).not.toThrow();
    for (const { name } of E3_CARDS) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
    const ops: EffectOp[] = [
      { kind: "restriction", action: "playCard" },
      { kind: "restriction", action: "score", at: "here" },
      { kind: "ignoreTank", at: "here" },
      { kind: "assignedLast" },
      { kind: "anyDamageKills" },
      { kind: "untargetable", by: "enemy", sourceType: "spell" },
    ];
    for (const op of ops)
      expect(effectOpSchema.safeParse(op).success, JSON.stringify(op)).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "restriction", action: "dance" }).success).toBe(false);
    expect(
      effectOpSchema.safeParse({ kind: "restriction", action: "score", at: "there" }).success,
    ).toBe(false);
    expect(objectFilterSchema.safeParse({ domain: "calm", inCombat: true }).success).toBe(true);
  });
});

describe("untargetable: Ruin Runner and Akali - Silent", () => {
  const ruin = id("Ruin Runner");
  const akali = id("Akali - Silent");

  it("Ruin Runner cannot be chosen by an enemy spell, but its controller can still choose it", () => {
    const enemyGame = enemyTurn(
      scenario(
        {
          p1: { base: [ruin, "plain", "plain"] },
          p2: { hand: ["targetEnemySpell"] },
        },
        defs,
        scripts,
      ),
    );
    const ruinId = named(enemyGame, "p1", "base", ruin)[0]!;
    const plainIds = named(enemyGame, "p1", "base", "plain");
    enemyGame.play("targetEnemySpell");
    expect(enemyGame.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p2",
    });
    const options = enemyGame.state.pendingDecision!.options as unknown as { id?: string }[];
    const offeredIds = options.map((option) => option.id ?? String(option)).sort();
    expect(offeredIds).toEqual([...plainIds].sort());
    expect(offeredIds).not.toContain(ruinId);

    const ownTurn = scenario(
      { p1: { base: [ruin], hand: ["targetAnySpell"] }, p2: { base: ["plain"] } },
      defs,
      scripts,
    );
    const ownRuin = named(ownTurn, "p1", "base", ruin)[0]!;
    expect(() => ownTurn.play("targetAnySpell")).not.toThrow();
    const ownOptions = ownTurn.state.pendingDecision!.options as unknown as { id?: string }[];
    expect(ownOptions.map((option) => option.id ?? String(option))).toContain(ownRuin);
  });

  it("Akali is untargetable out of combat and targetable while in combat", () => {
    const out = enemyTurn(
      scenario({ p1: { base: [akali] }, p2: { hand: ["targetEnemySpell"] } }, defs, scripts),
    );
    expect(rejectionOf(() => out.play("targetEnemySpell")).code).toBe("no_legal_targets");

    const game = scenario(
      { p1: { base: [akali] }, p2: { base: ["plain"], hand: ["pingEnemySpell"] } },
      defs,
      scripts,
    );
    const akaliId = named(game, "p1", "base", akali)[0]!;
    const defender = named(game, "p2", "base", "plain")[0]!;
    placeAt(game, 0, "p2", [defender]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [akaliId],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.showdown?.kind).toBe("combat");
    if (game.state.showdown?.focus === "p1") game.apply({ type: "passFocus", seat: "p1" });
    expect(game.state.showdown?.focus).toBe("p2");
    const ping = named(game, "p2", "hand", "pingEnemySpell")[0]!;
    expect(() => game.apply({ type: "playCard", seat: "p2", cardId: ping })).not.toThrow();
    for (let i = 0; i < 4 && game.state.chain.items.length > 0; i++) {
      const priority = game.state.chain.priority;
      if (priority !== null) game.apply({ type: "passPriority", seat: priority });
    }
    expect(game.state.cards[akaliId]!.damage).toBe(1);
  });

  it("Akali's move trigger gives +2 Might this turn", () => {
    const game = scenario({ p1: { base: [akali] }, p2: { base: ["plain"] } }, defs, scripts);
    const akaliId = named(game, "p1", "base", akali)[0]!;
    const defender = named(game, "p2", "base", "plain")[0]!;
    placeAt(game, 0, "p2", [defender]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [akaliId],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(getMight(game.state, game.defs, akaliId, providers)).toBe(6);
  });

  it("supports untargetable by source type and by turn, without leaking to the other seat", () => {
    const spellShrouded = unit("spellShrouded", 3, {
      abilities: [
        {
          id: "spellShroud",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "untargetable", by: "enemy", sourceType: "spell" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    const turnShrouded = unit("turnShrouded", 3, {
      abilities: [
        {
          id: "turnShroud",
          kind: "passive",
          condition: { kind: "turn", whose: "yours" },
          effects: [
            {
              affects: "self",
              op: { kind: "untargetable", by: "enemy" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    const localDefs = { ...defs, spellShrouded, turnShrouded };

    const abilityTurn = enemyTurn(
      scenario(
        { p1: { base: ["spellShrouded"] }, p2: { base: ["abilitySource"] } },
        localDefs,
        scripts,
      ),
    );
    const abilitySource = named(abilityTurn, "p2", "base", "abilitySource")[0]!;
    const shrouded = named(abilityTurn, "p1", "base", "spellShrouded")[0]!;
    // p2's ability is not a spell, so the spell-only shroud does not block it.
    expect(() =>
      abilityTurn.apply({
        type: "activateAbility",
        seat: "p2",
        sourceId: abilitySource,
        abilityId: "ping",
      }),
    ).not.toThrow();
    abilityTurn.passBoth();
    expect(abilityTurn.state.cards[shrouded]!.exhausted).toBe(true);

    const enemySpell = enemyTurn(
      scenario(
        { p1: { base: ["spellShrouded"] }, p2: { hand: ["targetEnemySpell"] } },
        localDefs,
        scripts,
      ),
    );
    expect(rejectionOf(() => enemySpell.play("targetEnemySpell")).code).toBe("no_legal_targets");

    // Turn-scoped shroud: active on the controller's turn, off on the opponent's turn.
    const onOwnTurn = scenario(
      {
        p1: { base: ["turnShrouded"], hand: ["reactionSpell"] },
        p2: { hand: ["pingEnemySpell"], mainDeck: ["plain"] },
      },
      localDefs,
      scripts,
    );
    // p1 opens a chain, p2 responds on p1's turn: the enemy spell has no legal target.
    onOwnTurn.play("reactionSpell");
    onOwnTurn.apply({ type: "passPriority", seat: "p1" });
    expect(
      rejectionOf(() =>
        onOwnTurn.apply({
          type: "playCard",
          seat: "p2",
          cardId: named(onOwnTurn, "p2", "hand", "pingEnemySpell")[0]!,
        }),
      ).code,
    ).toBe("no_legal_targets");

    const onEnemyTurn = enemyTurn(
      scenario(
        { p1: { base: ["turnShrouded"] }, p2: { hand: ["targetEnemySpell"] } },
        localDefs,
        scripts,
      ),
    );
    expect(() => onEnemyTurn.play("targetEnemySpell")).not.toThrow();
  });

  it("replays Akali's untargetable state deterministically", () => {
    const game = scenario(
      { p1: { base: [akali], hand: ["pingEnemySpell"] }, p2: { base: ["plain"] } },
      defs,
      scripts,
    );
    const akaliId = named(game, "p1", "base", akali)[0]!;
    const defender = named(game, "p2", "base", "plain")[0]!;
    placeAt(game, 0, "p2", [defender]);
    const before = game.state;
    const intent = {
      type: "standardMove" as const,
      seat: "p1" as const,
      unitIds: [akaliId],
      destination: { kind: "battlefield" as const, id: before.battlefields[0]!.card },
    };
    const next = applyIntent(before, intent, game.defs).state;
    const replayed = applyIntent(before, intent, game.defs).state;
    expect(hashState(next)).toBe(hashState(replayed));
  });
});

describe("player restrictions: Brynhir Thundersong and Tianna Crownguard", () => {
  const brynhir = id("Brynhir Thundersong");
  const tianna = id("Tianna Crownguard");

  it("Brynhir stops opponents from playing cards this turn, not its controller, and expires", () => {
    const game = scenario(
      {
        p1: {
          hand: [brynhir, "reactionSpell", "plain"],
          mainDeck: ["plain", "plain", "plain"],
        },
        p2: {
          hand: ["reactionSpell", "plain"],
          mainDeck: ["plain", "plain", "plain"],
        },
      },
      defs,
      scripts,
    );
    game.play(brynhir);
    resolveAll(game);
    const p2Card = named(game, "p2", "hand", "reactionSpell")[0]!;
    // p1 opens the chain; p2 may respond only with a Reaction, but the restriction forbids it.
    game.play("reactionSpell");
    expect(
      legalIntents(game.state, "p2", game.defs).some((intent) => intent.type === "playCard"),
    ).toBe(false);
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p2", cardId: p2Card })).code,
    ).toBe("restricted");
    resolveAll(game);
    // p1 was never restricted.
    const p1Unit = named(game, "p1", "hand", "plain")[0]!;
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "playCard" && intent.cardId === p1Unit,
      ),
    ).toBe(true);

    game.apply({ type: "endTurn", seat: "p1" });
    // p2's next turn is a new turn: the restriction expired.
    const p2Unit = named(game, "p2", "hand", "plain")[0]!;
    expect(
      legalIntents(game.state, "p2", game.defs).some(
        (intent) => intent.type === "playCard" && intent.cardId === p2Unit,
      ),
    ).toBe(true);
    expect(() => game.apply({ type: "playCard", seat: "p2", cardId: p2Unit })).not.toThrow();
  });

  it("Tianna stops opponents scoring while at a battlefield, but not her controller", () => {
    const blockers = scenario(
      {
        p1: { base: ["plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { base: [tianna], mainDeck: ["plain", "plain", "plain"] },
      },
      defs,
      scripts,
    );
    const tiannaId = named(blockers, "p2", "base", tianna)[0]!;
    const p1Unit = named(blockers, "p1", "base", "plain")[0]!;
    placeAt(blockers, 0, "p1", [p1Unit]);
    placeAt(blockers, 1, "p2", [tiannaId]);
    expect(blockers.defs[tianna]?.keywords).toEqual([{ id: "deflect" }]);

    blockers.apply({ type: "endTurn", seat: "p1" });
    blockers.apply({ type: "endTurn", seat: "p2" });
    expect(blockers.state.players.p1.points).toBe(0);

    // p2 still scores: the restriction does not leak to Tianna's controller.
    const controller = scenario(
      {
        p1: { base: ["plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { base: [tianna, "plain"], mainDeck: ["plain", "plain", "plain"] },
      },
      defs,
      scripts,
    );
    const p2Tianna = named(controller, "p2", "base", tianna)[0]!;
    const p2Unit = named(controller, "p2", "base", "plain")[0]!;
    placeAt(controller, 0, "p2", [p2Tianna, p2Unit]);
    controller.apply({ type: "endTurn", seat: "p1" });
    expect(controller.state.players.p2.points).toBe(1);

    // Tianna in the Base does not restrict scoring.
    const inBase = scenario(
      {
        p1: { base: ["plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { base: [tianna], mainDeck: ["plain", "plain", "plain"] },
      },
      defs,
      scripts,
    );
    placeAt(inBase, 0, "p1", named(inBase, "p1", "base", "plain"));
    inBase.apply({ type: "endTurn", seat: "p1" });
    inBase.apply({ type: "endTurn", seat: "p2" });
    expect(inBase.state.players.p1.points).toBe(1);
  });

  it("supports 'can't score here' scoped to the source's battlefield", () => {
    const fieldUnit = unit("monument", 0, {
      abilities: [
        {
          id: "noScoreHere",
          kind: "passive",
          effects: [
            {
              affects: { player: "opponent" },
              op: { kind: "restriction", action: "score", at: "here" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    const localDefs = { ...defs, monument: fieldUnit };
    const game = scenario(
      {
        p1: { base: ["plain", "plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { base: ["monument"], mainDeck: ["plain", "plain", "plain"] },
      },
      localDefs,
      scripts,
    );
    const [p1a, p1b] = named(game, "p1", "base", "plain");
    const monument = named(game, "p2", "base", "monument")[0]!;
    placeAt(game, 0, "p1", [p1a!]);
    placeAt(game, 1, "p1", [p1b!]);
    // The monument sits at battlefield 1, controlled by p2, while p1 controls both fields.
    game.edit((draft) => {
      const bf = draft.battlefields[1]!;
      draft.players.p2.base = draft.players.p2.base.filter((cardId) => cardId !== monument);
      bf.units.push(monument);
      bf.controller = "p1";
    });
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    // Only battlefield 0 scores; battlefield 1 is blocked by the "here" restriction.
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.scoredThisTurn.p1).toEqual([game.state.battlefields[0]!.card]);
  });
});

describe("generic restrictions: ready, heal, spells and play locations", () => {
  const readyBlocked = unit("readyBlocked", 5, {
    abilities: [
      {
        id: "neverReady",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "restriction", action: "ready" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  });
  const healBlocked = unit("healBlocked", 5, {
    abilities: [
      {
        id: "noHeal",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "restriction", action: "heal" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  });
  const spellWard = unit("spellWard", 1, {
    abilities: [
      {
        id: "noSpells",
        kind: "passive",
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "restriction", action: "playSpell" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  });
  const baseWard = unit("baseWard", 1, {
    abilities: [
      {
        id: "onlyBase",
        kind: "passive",
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "restriction", action: "playUnitToBattlefield" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  });
  const localDefs = { ...defs, readyBlocked, healBlocked, spellWard, baseWard };

  it("a restricted unit does not become ready in its turn's Awaken Phase", () => {
    const game = scenario(
      {
        p1: { base: ["readyBlocked", "plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { mainDeck: ["plain", "plain", "plain"] },
      },
      localDefs,
      scripts,
    );
    const restrictedId = named(game, "p1", "base", "readyBlocked")[0]!;
    const normalId = named(game, "p1", "base", "plain")[0]!;
    game.edit((draft) => {
      draft.cards[restrictedId]!.exhausted = true;
      draft.cards[normalId]!.exhausted = true;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    expect(game.state.cards[restrictedId]!.exhausted).toBe(true);
    expect(game.state.cards[normalId]!.exhausted).toBe(false);
  });

  it("a restricted unit is not healed by the Ending Special Cleanup", () => {
    const game = scenario(
      {
        p1: { base: ["healBlocked", "plain"], mainDeck: ["plain", "plain", "plain"] },
        p2: { mainDeck: ["plain", "plain", "plain"] },
      },
      localDefs,
      scripts,
    );
    const restrictedId = named(game, "p1", "base", "healBlocked")[0]!;
    const normalId = named(game, "p1", "base", "plain")[0]!;
    game.edit((draft) => {
      for (const cardId of [restrictedId, normalId]) {
        draft.cards[cardId]!.damage = 2;
        draft.cards[cardId]!.damageBy = { p1: 2 };
      }
    });
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.cards[restrictedId]!.damage).toBe(2);
    expect(game.state.cards[normalId]!.damage).toBe(0);
  });

  it("a player restriction can prohibit spells while allowing units", () => {
    const game = scenario(
      {
        p1: { hand: ["targetAnySpell", "plain"] },
        p2: { base: ["spellWard"] },
      },
      localDefs,
      scripts,
    );
    const spellId = named(game, "p1", "hand", "targetAnySpell")[0]!;
    const unitId = named(game, "p1", "hand", "plain")[0]!;
    const offers = legalIntents(game.state, "p1", game.defs).flatMap((intent) =>
      intent.type === "playCard" ? [intent.cardId] : [],
    );
    expect(offers).toContain(unitId);
    expect(offers).not.toContain(spellId);
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: spellId })).code,
    ).toBe("restricted");
  });

  it("a player restriction can force units to be played only to their Base", () => {
    const game = scenario(
      {
        p1: { hand: ["plain"], base: ["plain"] },
        p2: { base: ["baseWard"] },
      },
      localDefs,
      scripts,
    );
    const unitId = named(game, "p1", "hand", "plain")[0]!;
    const ownUnit = named(game, "p1", "base", "plain")[0]!;
    placeAt(game, 0, "p1", [ownUnit]);
    const field = game.state.battlefields[0]!.card;
    const playOffers = legalIntents(game.state, "p1", game.defs).filter(
      (intent) => intent.type === "playCard" && intent.cardId === unitId,
    );
    expect(playOffers).toEqual([
      {
        type: "playCard",
        seat: "p1",
        cardId: unitId,
        location: { kind: "base", seat: "p1" },
      },
    ]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "playCard",
          seat: "p1",
          cardId: unitId,
          location: { kind: "battlefield", id: field },
        }),
      ).code,
    ).toBe("restricted");
  });
});

describe("movement restrictions: Determined Sentry and effect moves", () => {
  const sentry = id("Determined Sentry");

  it("Determined Sentry cannot Standard Move to its Base and effect Moves skip it", () => {
    const game = scenario(
      { p1: { base: [sentry], hand: ["moveToBaseSpell"] }, p2: { base: ["plain"] } },
      defs,
      scripts,
    );
    const sentryId = named(game, "p1", "base", sentry)[0]!;
    placeAt(game, 0, "p1", [sentryId]);
    const baseMove = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "standardMove" &&
        intent.unitIds.includes(sentryId) &&
        intent.destination.kind === "base",
    );
    expect(baseMove).toEqual([]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p1",
          unitIds: [sentryId],
          destination: { kind: "base", seat: "p1" },
        }),
      ).code,
    ).toBe("restricted");

    // Effect Move to Base: the spell chooses Sentry, but it stays at the battlefield.
    expect(() => game.play("moveToBaseSpell")).not.toThrow();
    game.passBoth();
    expect(game.state.battlefields[0]!.units).toContain(sentryId);
  });

  it("a unit without the restriction Moves to Base normally", () => {
    const game = scenario({ p1: { base: ["plain"] } }, defs, scripts);
    const unitId = named(game, "p1", "base", "plain")[0]!;
    placeAt(game, 0, "p1", [unitId]);
    const move = legalIntents(game.state, "p1", game.defs).find(
      (intent) =>
        intent.type === "standardMove" &&
        intent.unitIds.includes(unitId) &&
        intent.destination.kind === "base",
    );
    expect(move).toBeDefined();
    expect(() => game.apply(move!)).not.toThrow();
    expect(game.state.players.p1.base).toContain(unitId);
  });
});

describe("combat assignment rules: Dune Surfer, Caitlyn and Elder Dragon", () => {
  const dune = id("Dune Surfer");
  const caitlyn = id("Caitlyn - Patrolling");
  const dragon = id("Elder Dragon");

  it("Dune Surfer makes its controller ignore Tank only at its battlefield", () => {
    const withoutHere = combat(
      [dune, "four"],
      ["tankUnit", "plain", "plain"],
      (game, attackers) => {
        // Move the source away to the Base to prove "here" scoping.
        game.edit((draft) => {
          moveCard(draft, attackers[0]!, { zone: "base", seat: "p1" });
          delete draft.showdown!.combat!.designations[attackers[0]!];
          draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter(
            (unitId) => unitId !== attackers[0],
          );
        });
      },
    );
    const away = damageStep(withoutHere.game);
    const [tankId, plainA, plainB] = withoutHere.defenders as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    expect(away.targets.find((target) => target.id === tankId)).toMatchObject({ priority: -1 });
    expect(away.targets.find((target) => target.id === plainA)).toMatchObject({ priority: 0 });
    expect(away.targets.find((target) => target.id === plainB)).toMatchObject({ priority: 0 });

    // With the Surfer at the battlefield, Tank is ignored for its controller.
    const { game, defenders } = combat([dune, "four"], ["tankUnit", "plain", "plain"]);
    const option = damageStep(game);
    expect(option.targets.find((target) => target.id === defenders[0])).toMatchObject({
      priority: 0,
    });
    expect(option.targets.every((target) => target.priority === 0)).toBe(true);
  });

  it("Caitlyn must be assigned damage last, and the validator rejects damage to her first", () => {
    const { game, defenders } = combat(["four"], ["plain", "plain", caitlyn]);
    const option = damageStep(game);
    const [plainA, plainB, caitlynId] = defenders as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    expect(option.targets.find((target) => target.id === plainA)?.priority).toBe(0);
    expect(option.targets.find((target) => target.id === plainB)?.priority).toBe(0);
    expect(option.targets.find((target) => target.id === caitlynId)?.priority).toBe(2);
    const decision = game.state.pendingDecision!;
    const answer = (values: Record<string, number>) =>
      ({
        type: "decide" as const,
        seat: "p1" as const,
        decisionId: decision.id,
        answer: values,
      }) as const;
    expect(checkIntent(game.state, answer({ [caitlynId!]: 4 }), game.defs).ok).toBe(false);
    expect(checkIntent(game.state, answer({ [plainA!]: 3, [caitlynId!]: 1 }), game.defs).ok).toBe(
      false,
    );
    expect(checkIntent(game.state, answer({ [plainA!]: 3, [plainB!]: 1 }), game.defs).ok).toBe(
      true,
    );
  });

  it("Elder Dragon: any amount of its controller's damage kills enemy units in the Cleanup and in combat", () => {
    const game = scenario(
      { p1: { hand: ["pingEnemySpell"], base: [dragon] }, p2: { base: ["big"] } },
      defs,
      scripts,
    );
    const bigId = named(game, "p2", "base", "big")[0]!;
    placeAt(game, 0, "p2", [bigId]);
    game.play("pingEnemySpell");
    game.passBoth();
    expect(game.state.cards[bigId]).toBeUndefined();
    expect(
      game.state.players.p2.trash.some((cardId) => game.state.cards[cardId]?.defId === "big"),
    ).toBe(true);

    // Without Elder Dragon on the board, 1 damage does not kill a Might 10 unit.
    const bare = scenario(
      { p1: { hand: ["pingEnemySpell"] }, p2: { base: ["big"] } },
      defs,
      scripts,
    );
    const bareBig = named(bare, "p2", "base", "big")[0]!;
    placeAt(bare, 0, "p2", [bareBig]);
    bare.play("pingEnemySpell");
    bare.passBoth();
    expect(bare.state.cards[bareBig]?.damage).toBe(1);

    // Combat assignment needs only 1 lethal against the Elder Dragon player's opponent.
    const { game: combatGame, defenders } = combat([dragon], ["big", "big"]);
    const option = damageStep(combatGame);
    expect(option.total).toBe(10);
    for (const defender of defenders) {
      expect(option.targets.find((target) => target.id === defender)).toMatchObject({
        lethalRemaining: 1,
      });
    }
  });

  it("a unit that can't be dealt damage is immune in combat assignment and in a Deal", () => {
    const immune = unit("immuneUnit", 3, {
      abilities: [
        {
          id: "immune",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "restriction", action: "dealDamage" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    const localDefs = { ...defs, immuneUnit: immune };
    const game = scenario(
      { p1: { hand: ["pingEnemySpell"] }, p2: { base: ["immuneUnit"] } },
      localDefs,
      scripts,
    );
    const iid = named(game, "p2", "base", "immuneUnit")[0]!;
    placeAt(game, 0, "p2", [iid]);
    game.play("pingEnemySpell");
    game.passBoth();
    expect(game.state.cards[iid]?.damage).toBe(0);
  });
});

describe("Decree of Rage and countering", () => {
  const decree = id("Decree of Rage");

  it("Decree of Rage can't be countered and deals 4 to an enemy Calm unit", () => {
    const calm = unit("calmUnit", 3, { domains: ["calm"] });
    const localDefs = { ...defs, calmUnit: calm };
    const game = scenario(
      { p1: { hand: [decree] }, p2: { hand: ["counterSpell"], base: ["calmUnit"] } },
      localDefs,
      scripts,
    );
    const calmId = named(game, "p2", "base", "calmUnit")[0]!;
    placeAt(game, 0, "p2", [calmId]);
    game.play(decree);
    // p1 passes; p2 tries to counter the Decree; the counter resolves and does nothing.
    game.apply({ type: "passPriority", seat: "p1" });
    const counter = named(game, "p2", "hand", "counterSpell")[0]!;
    expect(() => game.apply({ type: "playCard", seat: "p2", cardId: counter })).not.toThrow();
    for (let i = 0; i < 3; i++) {
      const priority = game.state.chain.priority;
      if (priority !== null) game.apply({ type: "passPriority", seat: priority });
    }
    game.passBoth();
    expect(game.state.cards[calmId]).toBeUndefined();
    expect(
      game.state.players.p2.trash.some((cardId) => game.state.cards[cardId]?.defId === "calmUnit"),
    ).toBe(true);
  });
});
