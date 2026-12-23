/**
 * Replacement effects as interceptors (367–371).
 *
 * A replacement effect changes how an event happens before it happens
 * (370.1): the replaced event does not happen, the events it was replaced by
 * do (370.1.a). The engine routes every replaceable event through `perform`,
 * which asks the interceptors whether they apply and executes only what is
 * left once none does.
 *
 * ## The pieces
 *
 * - `ReplaceableEvent`: an action routed through `perform` before it happens.
 * - `ReplacementEffect`: one active interceptor in `GameState.replacements`,
 *   plain data. Its `kind` names an entry of `EngineRules.replacementKinds`,
 *   which holds the behavior (`applies`, `replace`), like decision kinds and
 *   chain item types; the rules travel with each call, never in module
 *   state. "Delayed" replacements such as Prevent (438.7) are effects added
 *   to the state when created and removed when used or expired.
 * - Rule interceptors (`RULE_REPLACEMENTS`): replacements the rules
 *   themselves make (369.2: Burn Out), always active. Their kinds are the
 *   built-in `REPLACEMENT_KINDS`, always in the rules. Burn Out is the only one.
 *
 * ## Order
 *
 * `perform` takes the applicable interceptors, applies the first one that has
 * not yet applied in this chain (370.2: each replacement applies at most once
 * to an event and to the events that replaced it) and goes on with each
 * resulting event in turn, executing one before looking at the next, since
 * executing changes the state the next is checked against.
 *
 * Rule 372: when more than one effect applies to the same event, the
 * controller of the object acted on (`affectedSeat`) chooses which applies
 * first, one step at a time: after one has applied, the effects that still
 * apply to the resulting event are the next to choose from. With a single
 * applicable effect there is nothing to ask. The candidates are listed in
 * timestamp order (ties by id), which is also the order used when no one can
 * be asked (a call of `perform` outside `applyIntent`, a bot's preview). The
 * rule interceptors come after every effect, with no choice: they see the
 * event the effects left (Burn Out checks the number of cards actually taken).
 *
 * ## Depth
 *
 * 370.2 guarantees the chain ends, and the applied set enforces it, so a
 * chain only grows past `MAX_REPLACEMENT_DEPTH` when interceptors are added to
 * the state while it runs (a bug) or more than 10 replacements, Burn Out
 * included, legitimately apply to one event. Either way it throws an
 * `InternalEngineError` instead of silently not applying, which would change
 * the game. Effect ids must be unique (checked) and should not embed card ids,
 * which the projection relabels.
 */

import type { Draft } from "immer";
import { addBattlefieldToken, applyContested, placeUnit } from "./battlefields";
import { pushPending } from "./chain";
import { markCleanup } from "./cleanup";
import {
  printedReplacements,
  scriptReplacementKind,
  runReplacementSteps,
} from "./dsl/replacements";
import type { ReplacementAbility } from "./dsl/ability";
import type { BoundValue } from "./dsl/evaluate";
import type { CostExpr } from "./dsl/cost";
import type { EffectDuration } from "./dsl/duration";
import { tokenDefinitionId, type BattlefieldTokenName } from "./dsl/token";
import type { KeywordInstance } from "./dsl/keyword";
import { markAbilityUsed } from "./dsl/passives";
import { addEffect, thisTurnEnded } from "./layers";
import type { EngineRules } from "./chain";
import { executeKill, executeRecall, isOnBoard, markDamage, type DeathHook } from "./damage";
import { InternalEngineError } from "./errors";
import { executeMove, type MoveCause } from "./movement";
import { hasRestriction } from "./restrictions";
import { gainPoints, victoryScoreOf, victoryWinner, winGame, type PointSource } from "./points";
import { shuffle } from "./rng";
import { channel } from "./runes";
import {
  isPrintedUnitGear,
  isUnitLike,
  opponentOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItemPayload,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type KillCause,
  type Location,
  type Seat,
  type DelayedInstanceDuration,
} from "./types";
import { locateCard, markSeen, mintInstanceId, moveCard } from "./zones";
import type { DecisionRequest } from "./decision-kinds";

/* ---------------------------------------------------------------- */
/*  Events and effects                                              */
/* ---------------------------------------------------------------- */

/** Where `takeFromMainDeck` puts the cards: the hand (a draw, 409) or the trash (432.1.b). */
export type TakeDestination = "hand" | "trash";

/** An event a replacement effect can replace (370.1). Plain, serializable data. */
export type ReplaceableEvent =
  /** Take `count` cards from the top of `seat`'s Main Deck to `to` (409, 432.1). */
  | {
      readonly kind: "takeFromMainDeck";
      readonly seat: Seat;
      readonly count: number;
      readonly to: TakeDestination;
    }
  /**
   * 432.2.b–c: `seat` burns out. Produced by the Burn Out rule interceptor.
   * The first Burn Out of an action carries what is left of it (432.2.d):
   * `rest` more cards to take to `to`. Executing it recycles the trash, gives
   * the point and then completes the action from the state it left, burning
   * out again (`first: false`) while the Main Deck stays empty (432.3).
   */
  | {
      readonly kind: "burnOut";
      readonly seat: Seat;
      readonly first: true;
      readonly rest: number;
      readonly to: TakeDestination;
    }
  /** 432.3: a further Burn Out of the same action; its point cannot be replaced (432.3.b). */
  | { readonly kind: "burnOut"; readonly seat: Seat; readonly first: false }
  /**
   * Deal `amount` damage to unit `target` (418), marked by `responsible`
   * (142.3.a). An amount below 1 after the replacements is not dealt (438.4).
   */
  | {
      readonly kind: "dealDamage";
      readonly target: CardInstanceId;
      readonly amount: number;
      readonly source: CardInstanceId | null;
      /** Every source when the hit has its own (Combat, 418.6.c.1); `source` is the first. */
      readonly sources?: readonly CardInstanceId[];
      readonly responsible: Seat;
      readonly combat: boolean;
      readonly sourceType?: "spell" | "ability";
    }
  /** Kill `unit` (429), attributed to `attributedTo` (429.5). */
  | {
      readonly kind: "kill";
      readonly unit: CardInstanceId;
      readonly cause: KillCause;
      readonly attributedTo: CardInstanceId | null;
      /** Every object it is attributed to, when more than one (429.5.c.2). */
      readonly attributedToAll?: readonly CardInstanceId[];
      readonly attributedBy?: Seat;
      readonly attributedSourceType?: "spell" | "ability";
    }
  /** Recall `card` to its controller's Base (459.1); what "would die, recall instead" produces. */
  | { readonly kind: "recall"; readonly card: CardInstanceId }
  /**
   * `seat` gains `amount` points (194.1). `irreplaceable`: no replacement
   * applies to it (432.3.b); `perform` executes it as it is.
   */
  | {
      readonly kind: "gainPoints";
      readonly seat: Seat;
      readonly amount: number;
      readonly source: PointSource;
      readonly irreplaceable?: boolean;
    }
  | {
      readonly kind: "move";
      readonly unit: CardInstanceId;
      readonly destination: Location;
      readonly cause: MoveCause;
      /** Who caused the Move, kept through replacements. */
      readonly by?: Seat;
    }
  | { readonly kind: "reveal"; readonly card: CardInstanceId; readonly seat: Seat }
  /**
   * `seat` would reveal the top `count` cards of `owner`'s Main Deck to every
   * player (425): the batch act of `reveal amount`, before the per-card
   * `reveal` events it produces. A replacement (Void Hatchling) can change
   * it as a whole ("look at the top card first, may recycle it, then reveal").
   */
  | {
      readonly kind: "revealFromDeck";
      readonly seat: Seat;
      readonly owner: Seat;
      readonly count: number;
    }
  /**
   * 468.3.d.1: a Combat at `battlefield` ends in a tie (No Result with units
   * of both players still there). By default it Stages a Showdown and a
   * Combat there again; a replacement can recall all units instead (Symbol of
   * the Solari). The battlefield is the affected object (`event` binding).
   */
  | {
      readonly kind: "combatTie";
      readonly battlefield: CardInstanceId;
      readonly attacker: Seat;
      readonly defender: Seat;
    }
  /**
   * A token is about to be played from an effect (420): queued on the Chain
   * at `location`. `additionalCopies` is the extra copies a replacement
   * (Zilean - Time Mage) adds to this play. The affected object is the token.
   */
  | {
      readonly kind: "playToken";
      readonly token: string;
      readonly permanent: "unit" | "gear";
      readonly controller: Seat;
      readonly location: Location;
      readonly exhausted: boolean;
      readonly keywords?: readonly KeywordInstance[];
      readonly copyFrom?: CardInstanceId;
      readonly additionalCopies?: number;
    }
  /**
   * `card` enters the board at `location`, exhausted or ready. `created`: a
   * token an effect just created (440.2): it has no zone yet, so it is placed
   * rather than moved.
   */
  | {
      readonly kind: "enterBoard";
      readonly card: CardInstanceId;
      readonly created?: true;
      readonly exhausted: boolean;
      readonly controller?: Seat;
      readonly permanent?: "unit" | "gear";
      readonly location: Location;
      /** Enter the named battlefield token instead, adding it first if absent (Baron Nashor). */
      readonly addedBattlefield?: BattlefieldTokenName;
    }
  /** A player would score `amount` points from conquering or holding (E14). */
  | {
      readonly kind: "wouldScore";
      readonly seat: Seat;
      readonly amount: number;
      readonly source: "conquer" | "hold";
      readonly battlefield: CardInstanceId;
    }
  /** A player would draw `count` cards from their Main Deck to `to` (E14). */
  | {
      readonly kind: "wouldDraw";
      readonly seat: Seat;
      readonly count: number;
      readonly to: TakeDestination;
    }
  /** A card would go to its owner's Trash (or the destination the replacement chooses). */
  | {
      readonly kind: "wouldGoToTrash";
      readonly card: CardInstanceId;
      readonly owner: Seat;
      readonly to: "trash" | "banishment";
    }
  /** A unit would be stunned (E14). */
  | {
      readonly kind: "wouldStun";
      readonly unit: CardInstanceId;
      readonly by: Seat;
      readonly sourceType?: "spell" | "ability";
      /** Whether the causing spell or ability chose the unit. */
      readonly chooses?: boolean;
    }
  /** A unit would be given Might (E14). */
  | {
      readonly kind: "wouldGiveMight";
      readonly unit: CardInstanceId;
      readonly amount: number;
      readonly duration: EffectDuration;
      readonly min?: number;
      readonly max?: number;
      readonly sourceId: CardInstanceId | null;
      readonly controller: Seat;
      readonly sourceType?: "spell" | "ability";
      /** Whether the causing spell or ability chose the unit. */
      readonly chooses?: boolean;
    }
  /**
   * A player would channel `amount` runes (431), exhausted when asked. A
   * replacement can add more runes (`extraExhausted`), entered exhausted
   * (Seraphic Wyvern).
   */
  | {
      readonly kind: "channelRunes";
      readonly seat: Seat;
      readonly amount: number;
      readonly exhausted: boolean;
      readonly extraExhausted?: number;
    }
  /** A spell or ability would return a card to its owner's hand (428, Gangplank). */
  | {
      readonly kind: "wouldReturnToHand";
      readonly card: CardInstanceId;
      readonly owner: Seat;
      readonly by: Seat;
      readonly sourceId: CardInstanceId | null;
      readonly sourceType?: "spell" | "ability";
      readonly chooses: boolean;
    };

/** "Once each turn" / "N times each turn" (371). */
export interface ReplacementUses {
  readonly perTurn: number;
  /** Reset to 0 at the start of every turn. */
  readonly usedThisTurn: number;
}

/**
 * An active replacement effect (367). Its behavior is the
 * `EngineRules.replacementKinds` entry named by `kind`; `timestamp` orders it
 * among the others.
 */
export const SCRIPT_REPLACEMENT_EVENTS = [
  "kill",
  "recall",
  "dealDamage",
  "enterBoard",
  "playToken",
  "reveal",
  "revealFromDeck",
  "move",
  "combatTie",
  "wouldScore",
  "wouldDraw",
  "wouldGoToTrash",
  "wouldStun",
  "wouldGiveMight",
  "wouldReturnToHand",
  "channelRunes",
] as const;

export type ScriptReplacementEvent = (typeof SCRIPT_REPLACEMENT_EVENTS)[number];

export interface ScriptReplacementData {
  readonly ability: ReplacementAbility;
  readonly bindings: Readonly<Record<string, BoundValue>>;
  readonly duration?: DelayedInstanceDuration;
  readonly endsAfterTurn?: number;
  readonly once?: true;
  readonly printed?: true;
}

/**
 * 438: a Prevent tracked on a unit. `remaining` is the Prevent Value (438.1.b.1.a):
 * it shrinks as damage is prevented (438.3) and the effect goes when it reaches 0
 * (438.3.a); "all" never shrinks (438.3.c). `endsAfterTurn` is the turn whose Ending
 * Special Cleanup ends it ("this turn"); absent: it lasts until used.
 */
export interface PreventData {
  /** The protected unit; absent: every unit. */
  readonly target?: CardInstanceId;
  readonly remaining: number | "all";
  /** Only damage whose source is a spell or an ability (or both). */
  readonly sourceType?: "spell" | "ability" | "spellOrAbility";
  /** Only non-combat damage. */
  readonly excludeCombat?: true;
  readonly duration?: DelayedInstanceDuration;
  readonly endsAfterTurn?: number;
}

/** Whether a damage event's source type matches a prevent's filter. */
function matchesDamageSource(
  filter: PreventData["sourceType"],
  actual: "spell" | "ability" | undefined,
): boolean {
  if (filter === undefined) return true;
  if (filter === "spellOrAbility") return actual === "spell" || actual === "ability";
  return actual === filter;
}

export interface ReplacementEffect {
  readonly script?: ScriptReplacementData;
  /** Set on a Delayed Replacement made by the `prevent` step (kind `"prevent"`). */
  readonly prevent?: PreventData;

  /** Unique among the active effects and the rule interceptors. */
  readonly id: string;
  readonly kind: string;
  readonly timestamp: number;
  /** The object that created it; null for a rule of the game. */
  readonly sourceId: CardInstanceId | null;
  /** Who controls it (and makes its "may" choice, 371); null for a rule of the game. */
  readonly controller: Seat | null;
  /** Absent: no limit per turn. */
  readonly uses?: ReplacementUses;
}

/** How one kind of replacement behaves. */
export interface ReplacementKind {
  /** Whether it applies to `event` now. */
  readonly applies: (
    event: ReplaceableEvent,
    state: GameState,
    effect: ReplacementEffect,
    ctx: PerformContext,
  ) => boolean;
  /**
   * The events that happen instead, in order (370.1.a). `[]`: the event does
   * not happen at all (370.1.a.1). Must not change the state.
   */
  readonly replace: (
    event: ReplaceableEvent,
    state: GameState,
    effect: ReplacementEffect,
    ctx: PerformContext,
  ) => readonly ReplaceableEvent[];
  /**
   * Runs once the effect has been applied to `event`, with the state in the
   * draft, to spend what it tracks (a Prevent Value, 438.3). May change the state.
   */
  readonly used?: (
    draft: Draft<GameState>,
    event: ReplaceableEvent,
    effect: ReplacementEffect,
    ctx: PerformContext,
  ) => void;
}

/* ---------------------------------------------------------------- */
/*  perform                                                         */
/* ---------------------------------------------------------------- */

/**
 * How many replacements may apply in one chain (a replacement of a
 * replacement of…). The rules need no limit (370.2); this only turns a broken
 * interceptor into an error.
 */
export const MAX_REPLACEMENT_DEPTH = 10;

export interface PerformContext {
  /** The rules of this call: the replacement kinds among them. */
  readonly rules: EngineRules;
  /** Where executed events push the `GameEvent`s they produce, when given. */
  readonly events?: GameEvent[];
  /** The death hooks a performed `kill` runs (`killUnits` sets them). */
  readonly onDeath?: readonly DeathHook[];
  /** The definitions the death hooks read (`KillOptions.defs`). */
  readonly defs?: CardDefinitionMap;
  /** #1414: the cards dying together, for numbering repeated names in the question. */
  readonly group?: readonly EventGroupEntry[];
}

/** #1414: a card of a together-group, named and controlled when the group started. */
export interface EventGroupEntry {
  readonly id: CardInstanceId;
  readonly name: string;
  readonly controller: Seat;
}

/**
 * Whether a `kill` event would be replaced by a mandatory replacement effect
 * now, without applying it or asking optional choices (370.1.a.1). A unit
 * whose kill would be replaced is not killed by the event ("If this kills it").
 */
export function killWouldBeReplaced(
  state: GameState,
  event: Extract<ReplaceableEvent, { kind: "kill" }>,
  ctx: PerformContext,
): boolean {
  const stored =
    ctx.defs === undefined
      ? state.replacements
      : state.replacements.filter((effect) => !effect.script?.printed);
  const effects = [
    ...stored,
    ...printedReplacements(state, ctx.defs, event, ctx.rules.effectProviders),
  ].sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const effect of effects) {
    const ability = effect.script?.ability;
    if (ability?.may === true || ability?.cost !== undefined) continue;
    const limit = ability?.limit;
    if (limit?.per === "yourTurn" && effect.controller !== state.turn.turnPlayer) continue;
    if (effect.uses && effect.uses.usedThisTurn >= effect.uses.perTurn) continue;
    const kind = kindOf(effect, ctx.rules);
    if (!kind.applies(event, state, effect, ctx)) continue;
    const instead = kind.replace(event, state, effect, ctx);
    if (!instead.some((next) => next.kind === "kill" && next.unit === event.unit)) return true;
  }
  return false;
}

/** Whether any active or printed script replacement handles `event` now. */
export function hasScriptReplacement(
  state: GameState,
  defs: CardDefinitionMap | undefined,
  event: ScriptReplacementEvent,
): boolean {
  if (state.replacements.some((effect) => effect.script?.ability.event === event)) return true;
  if (defs === undefined) return false;
  return Object.values(defs).some(
    (def) =>
      def.abilities?.some((ability) => ability.kind === "replacement" && ability.event === event) ||
      def.keywords?.some(
        (keyword) => keyword.ability?.kind === "replacement" && keyword.ability.event === event,
      ),
  );
}

/** Per-intent choices and the current script's replacement chain. */
export interface ReplacementRuntime {
  readonly defs: CardDefinitionMap;
  readonly choose?: (
    seat: Seat,
    sourceId: CardInstanceId | null,
    /** The effect's optional cost, and the state it would be paid in. */
    cost?: CostExpr,
    state?: GameState,
    /** #1414: the event being replaced, the cards dying together and a ready entry. */
    event?: ReplaceableEvent,
    group?: readonly EventGroupEntry[],
    selfEntryReady?: boolean,
  ) => boolean;
  /**
   * 372: `seat` picks which of the effects applying to one event applies
   * first; `sources` are their source cards in candidate order, and the answer
   * is an index into them. `state` is the state the event happens in, for
   * what only it knows (a card that has just moved). Absent: the first one
   * (timestamp order).
   */
  readonly chooseOrder?: (
    seat: Seat,
    sources: readonly (CardInstanceId | null)[],
    state: GameState,
  ) => number;
  /** Whether `seat` can pay a replacement's optional cost now (371). */
  readonly canPay?: (
    seat: Seat,
    cost: CostExpr,
    sourceId: CardInstanceId | null,
    state: GameState,
  ) => boolean;
  /**
   * Pays a replacement's optional cost, with the Add abilities the choice named
   * (430.3; their events go to `events`); false when it could not be paid.
   */
  readonly pay?: (
    draft: Draft<GameState>,
    seat: Seat,
    cost: CostExpr,
    sourceId: CardInstanceId | null,
    events?: GameEvent[],
  ) => boolean;
  readonly preview?: <T>(run: () => T) => T;
  /**
   * A decision asked by the steps of a replacement's instructions: the replay
   * answers it in order like `choose`/`chooseOrder`, or throws to suspend the
   * intent and ask the player (Void Hatchling's "may recycle").
   */
  readonly stepDecision?: (
    seat: Seat,
    request: DecisionRequest,
    draft: Draft<GameState>,
  ) => DecisionValue;
  readonly chain?: ReadonlySet<string>;
  readonly declined?: ReadonlySet<string>;
  readonly collect?: ExecutedEvent[];
}

/**
 * An event that actually happened, with the new ids of the cards it moved (for
 * `dealDamage`, `kill` and `recall`: the card it affected, `[]` when it
 * found nothing to do).
 */
export interface ExecutedEvent {
  readonly event: ReplaceableEvent;
  readonly cards: readonly CardInstanceId[];
  /** An illegal Move may Recall its unit instead (449.2.c). */
  readonly recalled?: readonly CardInstanceId[];
}

/**
 * Perform `event`: apply the replacements in order (370.2) and execute what
 * remains. Returns the events that happened, in order; a replaced event is
 * not among them (370.1.a).
 */
export function perform(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  ctx: PerformContext,
): ExecutedEvent[] {
  const executed: ExecutedEvent[] = [];
  const runtime = ctx.rules.replacementRuntime;
  const context = ctx.defs === undefined && runtime ? { ...ctx, defs: runtime.defs } : ctx;
  performChain(
    draft,
    event,
    context,
    runtime?.chain ?? new Set(),
    runtime?.declined ?? new Set(),
    executed,
  );
  runtime?.collect?.push(...executed);
  return executed;
}

function performChain(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  ctx: PerformContext,
  applied: ReadonlySet<string>,
  declined: ReadonlySet<string>,
  executed: ExecutedEvent[],
): void {
  // 196: once the game is over nothing else happens; the rest of the
  // action that ended it (a Burn Out win, 432.3.c.1) is abandoned.
  if (draft.status.kind === "finished") return;
  const passed = new Set(declined);
  const effect =
    event.kind === "gainPoints" && event.irreplaceable === true
      ? undefined
      : chooseReplacement(draft, event, applied, passed, ctx);
  if (effect === undefined) {
    executed.push(execute(draft, event, ctx));
    if (event.kind === "burnOut" && event.first) {
      completeAfterBurnOut(draft, event, ctx, applied, passed, executed);
    }
    return;
  }
  if (applied.size >= MAX_REPLACEMENT_DEPTH) {
    throw new InternalEngineError(
      `Replacement ${effect.id} (${effect.kind}) would be the ${applied.size + 1}th in one chain; ` +
        `the limit is ${MAX_REPLACEMENT_DEPTH} (370.2 broken?)`,
    );
  }
  const kind = kindOf(effect, ctx.rules);
  const ability = effect.script?.ability;
  if (ability?.cost !== undefined) {
    const payer =
      ability.paidBy === "affected"
        ? affectedSeat(draft, event)
        : (effect.controller ?? affectedSeat(draft, event));
    const pay = ctx.rules.replacementRuntime?.pay;
    if (pay === undefined) throw new InternalEngineError("A replacement cost needs an intent");
    if (!pay(draft, payer, ability.cost, effect.sourceId, ctx.events)) {
      throw new InternalEngineError(`Replacement ${effect.id}: the cost could not be paid`);
    }
  }
  const instead = kind.replace(event, draft, effect, ctx);
  markUsed(draft, effect);
  kind.used?.(draft, event, effect, ctx);
  const chain = new Set(applied).add(effect.id);
  // An "as" replacement changes how the event happens: its instructions run
  // before the (possibly edited) event, so they can look or recycle before it
  // (Void Hatchling). An entrance keeps the instructions after it: they read
  // the new permanent's id (`entered`).
  if (effect.script?.ability.mode === "as" && event.kind !== "enterBoard") {
    executed.push(...runReplacementSteps(draft, event, effect, ctx, chain, passed));
    for (const next of instead) performChain(draft, next, ctx, chain, passed, executed);
    return;
  }
  const first = executed.length;
  for (const next of instead) performChain(draft, next, ctx, chain, passed, executed);
  const entered =
    event.kind === "enterBoard" && effect.script?.ability.mode === "as"
      ? executed
          .slice(first)
          .find((result) => result.event.kind === "enterBoard" && result.event.card === event.card)
          ?.cards[0]
      : undefined;
  executed.push(...runReplacementSteps(draft, event, effect, ctx, chain, passed, entered));
}

/**
 * The seat whose choices order the replacements of `event` (372): the
 * controller of the object acted on, or the player acted on (372.1). An
 * object with no controller (an Uncontrolled Battlefield, 372.2, or a card
 * that is gone) leaves it to the Turn Player.
 */
export function affectedSeat(state: GameState, event: ReplaceableEvent): Seat {
  const controller = (id: CardInstanceId): Seat => {
    const battlefield = state.battlefields.find((field) => field.card === id);
    return (
      (battlefield === undefined ? state.cards[id]?.controller : battlefield.controller) ??
      state.turn.turnPlayer
    );
  };
  switch (event.kind) {
    case "takeFromMainDeck":
    case "burnOut":
    case "gainPoints":
      return event.seat;
    case "enterBoard":
      return event.controller ?? controller(event.card);
    case "playToken":
      return event.controller;
    case "recall":
    case "reveal":
      return controller(event.card);
    case "revealFromDeck":
      return event.owner;
    case "dealDamage":
      return controller(event.target);
    case "kill":
    case "move":
      return controller(event.unit);
    case "combatTie":
      return event.attacker;
    case "wouldScore":
    case "wouldDraw":
      return event.seat;
    case "wouldGoToTrash":
      return event.owner;
    case "wouldStun":
    case "wouldGiveMight":
      return controller(event.unit);
    case "wouldReturnToHand":
      return controller(event.card);
    case "channelRunes":
      return event.seat;
  }
}

/** 194: gain the points of `event`, unless the player cannot gain points. */
function gainPointsIfAllowed(
  draft: Draft<GameState>,
  event: { readonly seat: Seat; readonly amount: number; readonly source: PointSource },
  ctx: PerformContext,
): GameEvent[] {
  if (
    ctx.defs !== undefined &&
    hasRestriction(
      draft as GameState,
      ctx.defs,
      event.seat,
      "gainPoints",
      ctx.rules.effectProviders,
    )
  ) {
    return [];
  }
  return gainPoints(draft, event.seat, event.amount, event.source);
}

/** Whether applying `effect` uses it up, because its instructions kill its own source. */
function consumesItself(effect: ReplacementEffect): boolean {
  const steps = effect.script?.ability.replaceWith;
  if (steps === undefined || steps === "skip") return false;
  return steps.some((step) => "kind" in step && step.kind === "kill" && step.target === "self");
}

/**
 * 373: units that die together are separate events, and the controller of the
 * replacements orders them. It only matters for one that is used up by applying
 * (Zhonya's Hourglass) with more units than copies: its controller picks which
 * unit it applies to, and that unit is put first. Returns `units` in the order
 * to kill them.
 */
export function orderSimultaneousDeaths(
  draft: Draft<GameState>,
  units: readonly CardInstanceId[],
  ctx: PerformContext,
  cause: KillCause,
): CardInstanceId[] {
  const runtime = ctx.rules.replacementRuntime;
  const ask = runtime?.stepDecision;
  const defs = ctx.defs ?? runtime?.defs;
  if (units.length < 2 || ask === undefined || defs === undefined) return [...units];
  const state = draft as GameState;
  const events = units.map((unit): ReplaceableEvent => ({
    kind: "kill",
    unit,
    cause,
    attributedTo: null,
  }));
  const effects = [
    ...state.replacements.filter((effect) => !effect.script?.printed),
    ...events.flatMap((event) =>
      printedReplacements(state, defs, event, ctx.rules.effectProviders),
    ),
  ].filter(
    (effect, index, all) =>
      consumesItself(effect) && all.findIndex((other) => other.id === effect.id) === index,
  );
  const applicable = (effect: ReplacementEffect) =>
    events.flatMap((event, index) =>
      kindOf(effect, ctx.rules).applies(event, state, effect, { ...ctx, defs })
        ? [units[index]!]
        : [],
    );
  const saved: CardInstanceId[] = [];
  for (const [index, effect] of effects.entries()) {
    const controller = effect.controller;
    if (controller === null) continue;
    const options = applicable(effect).filter((unit) => !saved.includes(unit));
    // Enough copies left for every unit they apply to: nothing to choose.
    const copies = effects.slice(index).filter((other) => other.controller === controller).length;
    if (options.length <= copies) continue;
    const answer = ask(
      controller,
      {
        kind: "chooseObjects",
        options,
        min: 1,
        max: 1,
        action: "save",
        ...(effect.sourceId === null ? {} : { source: effect.sourceId }),
      },
      draft,
    );
    const picked = Array.isArray(answer) ? options.find((unit) => unit === answer[0]) : undefined;
    if (picked !== undefined) saved.push(picked);
  }
  return [...saved, ...units.filter((unit) => !saved.includes(unit))];
}

/**
 * The next replacement to apply. Of the effects that apply now, the affected
 * player picks the first when there are several (372); a controller can then
 * decline a "may", and the declined interceptor is skipped for the rest of
 * this event (the choice is made again among the others). The rule
 * interceptors come last.
 */
function chooseReplacement(
  state: GameState,
  event: ReplaceableEvent,
  applied: ReadonlySet<string>,
  declined: Set<string>,
  ctx: PerformContext,
): ReplacementEffect | undefined {
  const ids = new Set(RULE_REPLACEMENTS.map((rule) => rule.id));
  for (const effect of state.replacements) {
    if (ids.has(effect.id)) throw new InternalEngineError(`Duplicate replacement id ${effect.id}`);
    ids.add(effect.id);
  }
  const stored =
    ctx.defs === undefined
      ? state.replacements
      : state.replacements.filter((effect) => !effect.script?.printed);
  const effects = [
    ...stored,
    ...printedReplacements(state, ctx.defs, event, ctx.rules.effectProviders),
  ].sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const available = (effect: ReplacementEffect): boolean => {
    if (applied.has(effect.id) || declined.has(effect.id)) return false;
    const limit = effect.script?.ability.limit;
    if (limit?.per === "yourTurn" && effect.controller !== state.turn.turnPlayer) return false;
    if (effect.uses && effect.uses.usedThisTurn >= effect.uses.perTurn) return false;
    return kindOf(effect, ctx.rules).applies(event, state, effect, ctx);
  };
  for (;;) {
    const candidates = effects.filter(available);
    if (candidates.length === 0) break;
    let effect = candidates[0]!;
    const order = ctx.rules.replacementRuntime?.chooseOrder;
    if (candidates.length > 1 && order !== undefined) {
      const index = order(
        affectedSeat(state, event),
        candidates.map((candidate) => candidate.sourceId),
        state,
      );
      const picked = candidates[index];
      if (picked === undefined) {
        throw new InternalEngineError(`Replacement order ${index} is not one of the candidates`);
      }
      effect = picked;
    }
    if (effect.script?.ability.may && effect.controller !== null) {
      const choose = ctx.rules.replacementRuntime?.choose;
      if (choose === undefined)
        throw new InternalEngineError("An optional replacement needs an intent");
      const optional = effect.script.ability;
      const payer = optional.paidBy === "affected" ? affectedSeat(state, event) : effect.controller;
      if (optional.cost !== undefined) {
        const canPay = ctx.rules.replacementRuntime?.canPay;
        if (canPay === undefined)
          throw new InternalEngineError("A replacement cost needs an intent");
        if (!canPay(payer, optional.cost, effect.sourceId, state)) {
          declined.add(effect.id);
          continue;
        }
      }
      // #1414: the entering card's own optional replacement can say its result.
      const selfEntryReady =
        event.kind === "enterBoard" &&
        event.card === effect.sourceId &&
        Array.isArray(optional.replaceWith) &&
        optional.replaceWith.some(
          (step) => step.kind === "modifyEntry" && step.exhausted === false,
        );
      if (!choose(payer, effect.sourceId, optional.cost, state, event, ctx.group, selfEntryReady)) {
        declined.add(effect.id);
        continue;
      }
    }
    return effect;
  }
  return RULE_REPLACEMENTS.find((effect) => available(effect));
}

function kindOf(effect: ReplacementEffect, rules: EngineRules): ReplacementKind {
  const kinds = rules.replacementKinds;
  const kind = Object.hasOwn(kinds, effect.kind) ? kinds[effect.kind] : undefined;
  if (kind === undefined) {
    throw new InternalEngineError(`Replacement ${effect.id}: unknown kind ${effect.kind}`);
  }
  return kind;
}

function markUsed(draft: Draft<GameState>, effect: ReplacementEffect): void {
  if (effect.script?.once) {
    draft.replacements = draft.replacements.filter((candidate) => candidate.id !== effect.id);
  }
  if (effect.uses === undefined) return;
  if (effect.script?.printed && effect.sourceId !== null) {
    markAbilityUsed(draft, effect.sourceId, effect.script.ability.id);
    return;
  }
  const stored = draft.replacements.find((r) => r.id === effect.id);
  if (stored?.uses) stored.uses.usedThisTurn += 1;
}

/** 371: "N times each turn" counters start over at the start of each turn. */
export function resetReplacementUses(draft: Draft<GameState>): void {
  for (const effect of draft.replacements) {
    if (effect.uses) effect.uses.usedThisTurn = 0;
  }
}

/* ---------------------------------------------------------------- */
/*  Execution                                                       */
/* ---------------------------------------------------------------- */

function execute(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  ctx: PerformContext,
): ExecutedEvent {
  switch (event.kind) {
    case "takeFromMainDeck":
      return { event, cards: takeFromMainDeck(draft, event.seat, event.count, event.to) };
    case "burnOut":
      burnOut(draft, event.seat, event.first, ctx);
      return { event, cards: [] };
    case "dealDamage": {
      const { target, amount, source, sources, responsible, combat, sourceType } = event;
      const info = {
        source,
        ...(sources ? { sources } : {}),
        responsible,
        combat,
        ...(sourceType === undefined ? {} : { sourceType }),
      };
      return { event, cards: markDamage(draft, target, amount, info, ctx.events) };
    }
    case "kill": {
      const cards = executeKill(
        draft,
        {
          unit: event.unit,
          cause: event.cause,
          attributedTo: event.attributedTo,
          ...(event.attributedToAll ? { attributedToAll: event.attributedToAll } : {}),
          ...(event.attributedBy === undefined ? {} : { attributedBy: event.attributedBy }),
          ...(event.attributedSourceType === undefined
            ? {}
            : { attributedSourceType: event.attributedSourceType }),
        },
        ctx.events,
        { rules: ctx.rules, ...(ctx.defs === undefined ? {} : { defs: ctx.defs }) },
        ctx.onDeath,
      );
      return { event, cards };
    }
    case "recall":
      return { event, cards: executeRecall(draft, event.card, ctx.events) };
    case "gainPoints":
      ctx.events?.push(...gainPointsIfAllowed(draft, event, ctx));
      return { event, cards: [] };
    case "move": {
      const result = executeMove(draft, event.unit, event.destination, ctx.events, event.by);
      return { event, cards: result.moved, recalled: result.recalled };
    }
    case "channelRunes": {
      const runes = channel(draft, event.seat, event.amount, { exhausted: event.exhausted });
      if (event.extraExhausted !== undefined && event.extraExhausted > 0) {
        runes.push(...channel(draft, event.seat, event.extraExhausted, { exhausted: true }));
      }
      return { event, cards: runes };
    }
    case "reveal": {
      const card = draft.cards[event.card];
      if (card === undefined) return { event, cards: [] };
      ctx.events?.push({
        kind: "revealed",
        seat: event.seat,
        cards: [event.card],
        defIds: [card.defId],
      });
      return { event, cards: [event.card] };
    }
    case "revealFromDeck": {
      const top = draft.players[event.owner].mainDeck.slice(0, Math.max(0, event.count));
      const shown: CardInstanceId[] = [];
      const local: GameEvent[] = [];
      for (const card of top) {
        const nested: ExecutedEvent[] = [];
        performChain(
          draft,
          { kind: "reveal", card, seat: event.seat },
          { ...ctx, events: local },
          new Set(),
          new Set(),
          nested,
        );
        shown.push(
          ...nested
            .filter(({ event: done }) => done.kind === "reveal")
            .flatMap(({ cards }) => cards),
        );
      }
      if (shown.length > 0) {
        for (const viewer of ["p1", "p2"] as const) markSeen(draft, shown, viewer);
      }
      const combined: GameEvent[] = [];
      for (const produced of local) {
        const previous = combined.at(-1);
        if (
          produced.kind === "revealed" &&
          previous?.kind === "revealed" &&
          produced.seat === previous.seat
        ) {
          combined[combined.length - 1] = {
            ...previous,
            cards: [...previous.cards, ...produced.cards],
            defIds: [...previous.defIds, ...produced.defIds],
          };
        } else {
          combined.push(produced);
        }
      }
      ctx.events?.push(...combined);
      return { event, cards: shown };
    }
    case "combatTie":
      // 468.3.d.1: the caller restages when the tie event executes; a
      // replacement (mode "instead") skips that execution.
      return { event, cards: [] };
    case "wouldScore": {
      ctx.events?.push(...gainPointsIfAllowed(draft, event, ctx));
      return { event, cards: [] };
    }
    case "wouldDraw": {
      const inner: ExecutedEvent[] = [];
      performChain(
        draft,
        { kind: "takeFromMainDeck", seat: event.seat, count: event.count, to: event.to },
        ctx,
        new Set(),
        new Set(),
        inner,
      );
      const cards = inner
        .filter((done) => done.event.kind === "takeFromMainDeck" && done.event.to === event.to)
        .flatMap((done) => done.cards);
      return { event, cards };
    }
    case "wouldGoToTrash":
      // The caller moves the card to the destination the event carries.
      return { event, cards: [] };
    case "wouldReturnToHand":
      // The caller moves the card to its owner's hand.
      return { event, cards: [] };
    case "wouldStun": {
      const card = draft.cards[event.unit];
      if (!isOnBoard(draft as GameState, event.unit) || card === undefined || card.stunned) {
        return { event, cards: [] };
      }
      if (
        ctx.defs !== undefined &&
        !isUnitLike(draft as GameState, ctx.defs[card.defId], event.unit)
      ) {
        return { event, cards: [] };
      }
      card.stunned = true;
      ctx.events?.push({ kind: "stunned", unit: event.unit, by: event.by });
      markCleanup(draft, "statusChange");
      return { event, cards: [event.unit] };
    }
    case "wouldGiveMight": {
      if (ctx.defs === undefined) throw new InternalEngineError("wouldGiveMight needs defs");
      if (
        event.amount === 0 ||
        !isOnBoard(draft as GameState, event.unit) ||
        (event.duration === "thisTurn" && thisTurnEnded(draft as GameState))
      ) {
        return { event, cards: [] };
      }
      addEffect(
        draft,
        ctx.defs,
        {
          sourceId: event.sourceId ?? event.unit,
          target: event.unit,
          op: {
            kind: "modifyMight",
            amount: event.amount,
            ...(event.min === undefined ? {} : { min: event.min }),
            ...(event.max === undefined ? {} : { max: event.max }),
          },
          duration: event.duration,
          controller: event.controller,
        },
        ctx.rules.effectProviders,
      );
      return { event, cards: [event.unit] };
    }
    case "playToken": {
      const copies = 1 + (event.additionalCopies ?? 0);
      const created: CardInstanceId[] = [];
      for (let i = 0; i < copies; i += 1) {
        const id = mintInstanceId(draft);
        draft.cards[id] = {
          id,
          defId: tokenDefinitionId(event.token),
          owner: event.controller,
          controller: event.controller,
          token: true,
          exhausted: event.exhausted,
          damage: 0,
          damageBy: {},
          lastDamage: null,
          timestamp: draft.nextTimestamp++,
        };
        pushPending(draft, {
          kind: "card",
          controller: event.controller,
          sourceId: id,
          createdToken: true,
          payload: {
            type: event.permanent === "unit" ? "playUnit" : "playGear",
            location: event.location,
            exhausted: event.exhausted,
            keywords: event.keywords ?? [],
            ...(event.copyFrom === undefined ? {} : { copyFrom: event.copyFrom }),
          } as unknown as ChainItemPayload,
        });
        created.push(id);
      }
      return { event, cards: created };
    }
    case "enterBoard": {
      const controller = event.controller ?? draft.cards[event.card]!.controller;
      let location = event.location;
      if (event.addedBattlefield !== undefined) {
        const added = addBattlefieldToken(draft, event.addedBattlefield, controller, {
          ifAbsent: true,
        });
        location = { kind: "battlefield", id: added.card };
      }
      let placed: CardInstanceId;
      if (event.created) {
        placed = placeCreated(draft, event.card, location, controller, event.permanent === "gear");
      } else if (event.permanent === "gear") {
        const index =
          location.kind === "battlefield"
            ? draft.battlefields.findIndex((bf) => bf.card === location.id)
            : -1;
        if (location.kind === "battlefield" && index < 0) {
          throw new InternalEngineError(`No battlefield ${location.id}`);
        }
        placed = moveCard(
          draft,
          event.card,
          index < 0
            ? { zone: "base", seat: controller }
            : { zone: "battlefield", battlefield: index, slot: "gear" },
          { controller },
        );
        markCleanup(draft, "boardChange");
      } else {
        placed = placeUnit(draft, event.card, location, { controller });
      }
      draft.cards[placed]!.exhausted = event.exhausted;
      const placedDef = ctx.defs?.[draft.cards[placed]!.defId];
      if (ctx.defs !== undefined && isPrintedUnitGear(placedDef)) {
        addEffect(
          draft,
          ctx.defs,
          {
            sourceId: placed,
            target: placed,
            op: { kind: "unitGear", might: placedDef!.might! },
            duration: "whileSourceOnBoard",
          },
          ctx.rules.effectProviders,
        );
      }
      return { event, cards: [placed] };
    }
  }
}

/**
 * 440.2: a token an effect created enters its Location straight from nowhere.
 * Same placement as `moveCard` into the Base or a battlefield, with no zone to
 * leave; a unit makes the battlefield Contested (`placeUnit`).
 */
function placeCreated(
  draft: Draft<GameState>,
  card: CardInstanceId,
  location: Location,
  controller: Seat,
  gear: boolean,
): CardInstanceId {
  if (locateCard(draft as GameState, card) !== null) {
    throw new InternalEngineError(`Token ${card} is already somewhere: it was not just created`);
  }
  if (location.kind === "base") {
    draft.players[controller].base.push(card);
  } else {
    const index = draft.battlefields.findIndex((bf) => bf.card === location.id);
    if (index < 0) throw new InternalEngineError(`No battlefield ${location.id}`);
    if (gear) {
      draft.battlefields[index]!.gear.push(card);
    } else {
      draft.battlefields[index]!.units.push(card);
      applyContested(draft, index, controller);
    }
  }
  draft.cards[card]!.controller = controller;
  markCleanup(draft, "boardChange");
  return card;
}

/** Move up to `count` cards from the top of the Main Deck; fewer when it runs out. */
function takeFromMainDeck(
  draft: Draft<GameState>,
  seat: Seat,
  count: number,
  to: TakeDestination,
): CardInstanceId[] {
  const moved: CardInstanceId[] = [];
  for (let i = 0; i < count; i++) {
    const top = draft.players[seat].mainDeck[0];
    if (top === undefined) break;
    moved.push(moveCard(draft, top, { zone: to, seat }));
  }
  return moved;
}

/**
 * 432.2.b–c: recycle the trash into the Main Deck in random order, then the
 * opponent gains 1 point (in a 1v1 the only opponent, so no decision). The
 * trash goes as a whole (432.2.b); a rune in it would belong in the Rune Deck
 * (417.1.b), but nothing puts one there yet. The point is a performed
 * `gainPoints`: replaceable for the first Burn Out of the action, not for the
 * ones after it (432.3.b), which also win the game at once when they take the
 * opponent to the Victory Score with more points than every other player
 * (432.3.c, 432.3.c.1). The first one's point waits for the Cleanup (323.1).
 */
function burnOut(draft: Draft<GameState>, seat: Seat, first: boolean, ctx: PerformContext): void {
  const trash = [...draft.players[seat].trash];
  let order = trash;
  if (trash.length > 1) {
    const shuffled = shuffle(draft.rng, trash);
    draft.rng = shuffled.rng;
    order = shuffled.items;
  }
  for (const id of order) moveCard(draft, id, { zone: "mainDeck", seat, position: "bottom" });
  const pointTo = opponentOf(seat);
  ctx.events?.push({ kind: "burnOut", seat, recycled: trash.length, pointTo });
  perform(
    draft,
    { kind: "gainPoints", seat: pointTo, amount: 1, source: "burnOut", irreplaceable: !first },
    ctx,
  );
  if (
    !first &&
    draft.status.kind !== "finished" &&
    victoryWinner(draft, ctx.defs, ctx.rules.effectProviders) === pointTo
  ) {
    const ended = winGame(draft, pointTo, "victory");
    ctx.events?.push(ended);
  }
}

/**
 * 432.2.d, 432.3: complete the action after its first Burn Out, from the
 * state the Burn Out left (so an effect that changed the deck or the trash in
 * between is seen). While cards are left to take: take what the Main Deck
 * holds; when it is empty, burn out again. Runs in the chain of the first
 * Burn Out, so neither the Burn Out rule nor any replacement already applied
 * applies to these pieces again (370.2). Stops when the game ends
 * (432.3.a). Each further Burn Out gives the opponent a point, so the
 * opponent reaches the Victory Score within `victoryScore + 1` of them;
 * more is an engine bug.
 */
function completeAfterBurnOut(
  draft: Draft<GameState>,
  event: Extract<ReplaceableEvent, { kind: "burnOut"; first: true }>,
  ctx: PerformContext,
  chain: ReadonlySet<string>,
  declined: ReadonlySet<string>,
  executed: ExecutedEvent[],
): void {
  const { seat, to } = event;
  let rest = event.rest;
  let repeats = 0;
  while (rest > 0 && draft.status.kind !== "finished") {
    const inDeck = draft.players[seat].mainDeck.length;
    if (inDeck > 0) {
      const count = Math.min(rest, inDeck);
      performChain(
        draft,
        { kind: "takeFromMainDeck", seat, count, to },
        ctx,
        chain,
        declined,
        executed,
      );
      rest -= count;
      continue;
    }
    repeats += 1;
    if (repeats > victoryScoreOf(draft, ctx.defs, ctx.rules.effectProviders) + 1) {
      throw new InternalEngineError(
        `Burn Out repeated ${repeats} times for ${seat} with no winner (432.3.a)`,
      );
    }
    performChain(draft, { kind: "burnOut", seat, first: false }, ctx, chain, declined, executed);
  }
}

/* ---------------------------------------------------------------- */
/*  Rule interceptors                                               */
/* ---------------------------------------------------------------- */

const BURN_OUT_KIND = "rule:burnOut";

/**
 * Burn Out (432, 369.2): taking more cards to the hand (a draw, 432.1.a) or
 * the trash (a burn, 432.1.b) than the Main Deck holds becomes "take what there is" (432.1.a) and the Burn Out
 * (432.2.b–c), which carries the rest of the take and completes it once it
 * has happened (432.2.d, `completeAfterBurnOut`): the rest is planned from the
 * state after the Burn Out, not before. While the deck stays empty the action
 * burns out again (432.3), each further point irreplaceable (432.3.b) and
 * winning at once (432.3.c); the game's end abandons the action.
 */
const burnOutKind: ReplacementKind = Object.freeze<ReplacementKind>({
  applies: (event, state) =>
    event.kind === "takeFromMainDeck" && event.count > state.players[event.seat].mainDeck.length,
  replace: (event, state) => {
    if (event.kind !== "takeFromMainDeck") return [event];
    const { seat, to } = event;
    const available = state.players[seat].mainDeck.length;
    const instead: ReplaceableEvent[] = [];
    if (available > 0) instead.push({ kind: "takeFromMainDeck", seat, count: available, to });
    instead.push({ kind: "burnOut", seat, first: true, rest: event.count - available, to });
    return instead;
  },
});

/** The kind of a Prevent (438.7): a Delayed Replacement of `dealDamage` on one unit. */
export const PREVENT_KIND = "prevent";

/**
 * 438: "Prevent the next X damage that would be dealt to a unit". The damage is
 * replaced by the same damage reduced by the Prevent Value, never below 0
 * (438.2, 438.2.a); with nothing left it is not dealt at all (438.4). Bonus
 * Damage is already in the amount (438.1.a.1, 715.4.a). `used` spends the
 * prevented part from the Prevent Value (438.3) and ends the effect at 0.
 */
const preventKind: ReplacementKind = Object.freeze<ReplacementKind>({
  applies: (event, state, effect) =>
    event.kind === "dealDamage" &&
    effect.prevent !== undefined &&
    (effect.prevent.target === undefined || event.target === effect.prevent.target) &&
    (effect.prevent.target === undefined || Object.hasOwn(state.cards, effect.prevent.target)) &&
    event.amount >= 1 &&
    matchesDamageSource(effect.prevent.sourceType, event.sourceType) &&
    !(effect.prevent.excludeCombat === true && event.combat),
  replace: (event, _state, effect) => {
    if (event.kind !== "dealDamage" || effect.prevent === undefined) return [event];
    const { remaining } = effect.prevent;
    if (remaining === "all") return [];
    const left = event.amount - remaining;
    return left >= 1 ? [{ ...event, amount: left }] : [];
  },
  used: (draft, event, effect, ctx) => {
    const stored = draft.replacements.find((candidate) => candidate.id === effect.id);
    if (event.kind !== "dealDamage" || stored?.prevent === undefined) return;
    const { remaining } = stored.prevent;
    // 438.3: what the Prevent took out of this damage, for the log.
    ctx.events?.push({
      kind: "damagePrevented",
      target: event.target,
      amount: remaining === "all" ? event.amount : Math.min(remaining, event.amount),
      source: event.source,
      responsible: event.responsible,
      combat: event.combat,
    });
    if (remaining === "all") return;
    const next = remaining - Math.min(remaining, event.amount);
    if (next <= 0) {
      draft.replacements = draft.replacements.filter((candidate) => candidate.id !== effect.id);
    } else {
      stored.prevent.remaining = next;
    }
  },
});

/**
 * 438.5: how much damage the Prevents on `unit` still absorb (438.5.a), or
 * "all" when one prevents everything (438.5.b). Combat assignment adds it to the
 * lethal damage of the unit.
 */
export function preventValueOf(state: GameState, unit: CardInstanceId): number | "all" {
  let total = 0;
  for (const effect of state.replacements) {
    const prevent = effect.prevent;
    if (prevent === undefined) continue;
    if (prevent.target !== undefined && prevent.target !== unit) continue;
    // Combat damage has no source type: a prevent restricted to damages from
    // spells/abilities or excluding combat never absorbs it.
    if (prevent.sourceType !== undefined || prevent.excludeCombat === true) continue;
    if (prevent.remaining === "all") return "all";
    total += prevent.remaining;
  }
  return total;
}

/** The built-in replacement kinds; `engineRules` adds others but cannot replace these. */
export const REPLACEMENT_KINDS: Readonly<Record<string, ReplacementKind>> = Object.freeze({
  [BURN_OUT_KIND]: burnOutKind,
  [PREVENT_KIND]: preventKind,
  script: scriptReplacementKind,
});

/** The replacements the rules make, always active, after every effect (369.2). */
export const RULE_REPLACEMENTS: readonly ReplacementEffect[] = Object.freeze([
  Object.freeze({
    id: BURN_OUT_KIND,
    kind: BURN_OUT_KIND,
    timestamp: 0,
    sourceId: null,
    controller: null,
  }),
]);
