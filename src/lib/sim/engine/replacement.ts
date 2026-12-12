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
 * - `ReplaceableEvent`: what can be replaced. `takeFromMainDeck` (draws),
 *   `burnOut`, `gainPoints` (only the Burn Out point so far), `dealDamage`,
 *   `kill` and `recall` are performed (the last three by `damage.ts`);
 *   `enterBoard` is the shape the card-script issues (Phase 3) fill in.
 * - `ReplacementEffect`: one active interceptor in `GameState.replacements`,
 *   plain data. Its `kind` names an entry of `REPLACEMENT_KINDS`, which holds
 *   the behavior (`applies`, `replace`), like decision kinds and chain item
 *   types. "Delayed" replacements such as Prevent (438.7) are effects added to
 *   the state when created and removed when used or expired (Phase 3).
 * - Rule interceptors (`RULE_REPLACEMENTS`): replacements the rules
 *   themselves make (369.2: Burn Out), always active, kinds of the same
 *   registry. Burn Out is the only one.
 *
 * ## Order
 *
 * `perform` takes the applicable interceptors, applies the first one that has
 * not yet applied in this chain (370.2: each replacement applies at most once
 * to an event and to the events that replaced it) and goes on with each
 * resulting event in turn, executing one before looking at the next, since
 * executing changes the state the next is checked against.
 *
 * Effects apply in timestamp order (ties by id), then the rule interceptors.
 * The rules set no general order between two replacements that apply to the
 * same event; the only example (467.2.c.5) lets the controller of the
 * affected unit choose. That choice is Phase 3 (`chooseReplacement` below);
 * until then the order is deterministic. Rules go last so they see the event
 * the effects left: Burn Out checks the number of cards actually taken.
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
import { executeKill, executeRecall, markDamage, type DeathHook } from "./damage";
import { InternalEngineError } from "./errors";
import { gainPoints, victoryWinner, winGame, type PointSource } from "./points";
import { shuffle } from "./rng";
import {
  opponentOf,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type KillCause,
  type Location,
  type Seat,
} from "./types";
import { moveCard } from "./zones";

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
    }
  /** Kill `unit` (429), attributed to `attributedTo` (429.5). */
  | {
      readonly kind: "kill";
      readonly unit: CardInstanceId;
      readonly cause: KillCause;
      readonly attributedTo: CardInstanceId | null;
      /** Every object it is attributed to, when more than one (429.5.c.2). */
      readonly attributedToAll?: readonly CardInstanceId[];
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
  /** `card` enters the board at `location`, exhausted or ready. Phase 3. */
  | {
      readonly kind: "enterBoard";
      readonly card: CardInstanceId;
      readonly exhausted: boolean;
      readonly location: Location;
    };

/** "Once each turn" / "N times each turn" (371). */
export interface ReplacementUses {
  readonly perTurn: number;
  /** Reset to 0 at the start of every turn. */
  readonly usedThisTurn: number;
}

/**
 * An active replacement effect (367). Its behavior is the `REPLACEMENT_KINDS`
 * entry named by `kind`; `timestamp` orders it among the others.
 */
export interface ReplacementEffect {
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
  ) => boolean;
  /**
   * The events that happen instead, in order (370.1.a). `[]`: the event does
   * not happen at all (370.1.a.1). Must not change the state.
   */
  readonly replace: (
    event: ReplaceableEvent,
    state: GameState,
    effect: ReplacementEffect,
  ) => readonly ReplaceableEvent[];
}

/* ---------------------------------------------------------------- */
/*  Registry                                                        */
/* ---------------------------------------------------------------- */

const KINDS: Record<string, ReplacementKind> = {};

/** The registered replacement kinds, by name (read-only view). */
export const REPLACEMENT_KINDS: Readonly<Record<string, ReplacementKind>> = KINDS;

/**
 * Register a replacement kind and return a function that removes it.
 * Registering the same kind again is a no-op; a different kind under a
 * registered name is an engine bug.
 */
export function registerReplacementKind(name: string, kind: ReplacementKind): () => void {
  const existing = Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
  if (existing !== undefined && existing !== kind) {
    throw new InternalEngineError(`Replacement kind ${name} is already registered`);
  }
  KINDS[name] = kind;
  return () => {
    if (KINDS[name] === kind) delete KINDS[name];
  };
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
  /** Where executed events push the `GameEvent`s they produce, when given. */
  readonly events?: GameEvent[];
  /** The death hooks a performed `kill` runs (`killUnits` sets them). */
  readonly onDeath?: readonly DeathHook[];
}

/**
 * An event that actually happened, with the new ids of the cards it moved (for
 * `dealDamage`, `kill` and `recall`: the card it affected, `[]` when it
 * found nothing to do).
 */
export interface ExecutedEvent {
  readonly event: ReplaceableEvent;
  readonly cards: readonly CardInstanceId[];
}

/**
 * Perform `event`: apply the replacements in order (370.2) and execute what
 * remains. Returns the events that happened, in order; a replaced event is
 * not among them (370.1.a).
 */
export function perform(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  ctx: PerformContext = {},
): ExecutedEvent[] {
  const executed: ExecutedEvent[] = [];
  performChain(draft, event, ctx, new Set(), executed);
  return executed;
}

function performChain(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  ctx: PerformContext,
  applied: ReadonlySet<string>,
  executed: ExecutedEvent[],
): void {
  // 196: once the game is over nothing else happens; the rest of the
  // action that ended it (a Burn Out win, 432.3.c.1) is abandoned.
  if (draft.status.kind === "finished") return;
  const effect =
    event.kind === "gainPoints" && event.irreplaceable === true
      ? undefined
      : chooseReplacement(draft, event, applied);
  if (effect === undefined) {
    executed.push({ event, cards: execute(draft, event, ctx) });
    if (event.kind === "burnOut" && event.first) {
      completeAfterBurnOut(draft, event, ctx, applied, executed);
    }
    return;
  }
  if (applied.size >= MAX_REPLACEMENT_DEPTH) {
    throw new InternalEngineError(
      `Replacement ${effect.id} (${effect.kind}) would be the ${applied.size + 1}th in one chain; ` +
        `the limit is ${MAX_REPLACEMENT_DEPTH} (370.2 broken?)`,
    );
  }
  const instead = kindOf(effect).replace(event, draft, effect);
  markUsed(draft, effect);
  const chain = new Set(applied).add(effect.id);
  for (const next of instead) performChain(draft, next, ctx, chain, executed);
}

/**
 * The replacement that applies next to `event`, or undefined. Phase 3: when
 * two or more apply, the controller of the affected object chooses
 * (467.2.c.5), through a pending decision; for now the first by timestamp.
 */
function chooseReplacement(
  state: GameState,
  event: ReplaceableEvent,
  applied: ReadonlySet<string>,
): ReplacementEffect | undefined {
  const ids = new Set(RULE_REPLACEMENTS.map((rule) => rule.id));
  for (const effect of state.replacements) {
    if (ids.has(effect.id)) throw new InternalEngineError(`Duplicate replacement id ${effect.id}`);
    ids.add(effect.id);
  }
  const effects = [...state.replacements].sort(
    (a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return [...effects, ...RULE_REPLACEMENTS].find(
    (effect) =>
      !applied.has(effect.id) &&
      (effect.uses === undefined || effect.uses.usedThisTurn < effect.uses.perTurn) &&
      kindOf(effect).applies(event, state, effect),
  );
}

function kindOf(effect: ReplacementEffect): ReplacementKind {
  const kind = Object.hasOwn(KINDS, effect.kind) ? KINDS[effect.kind] : undefined;
  if (kind === undefined) {
    throw new InternalEngineError(`Replacement ${effect.id}: unknown kind ${effect.kind}`);
  }
  return kind;
}

function markUsed(draft: Draft<GameState>, effect: ReplacementEffect): void {
  if (effect.uses === undefined) return;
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
): CardInstanceId[] {
  switch (event.kind) {
    case "takeFromMainDeck":
      return takeFromMainDeck(draft, event.seat, event.count, event.to);
    case "burnOut":
      burnOut(draft, event.seat, event.first, ctx);
      return [];
    case "dealDamage": {
      const { target, amount, source, sources, responsible, combat } = event;
      const info = { source, ...(sources ? { sources } : {}), responsible, combat };
      return markDamage(draft, target, amount, info, ctx.events);
    }
    case "kill":
      return executeKill(
        draft,
        {
          unit: event.unit,
          cause: event.cause,
          attributedTo: event.attributedTo,
          ...(event.attributedToAll ? { attributedToAll: event.attributedToAll } : {}),
        },
        ctx.events,
        ctx.onDeath,
      );
    case "recall":
      return executeRecall(draft, event.card, ctx.events);
    case "gainPoints":
      ctx.events?.push(...gainPoints(draft, event.seat, event.amount, event.source));
      return [];
    case "enterBoard":
      throw new InternalEngineError(`perform: ${event.kind} is not performed yet`);
  }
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
  if (!first && draft.status.kind !== "finished" && victoryWinner(draft) === pointTo) {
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
  executed: ExecutedEvent[],
): void {
  const { seat, to } = event;
  let rest = event.rest;
  let repeats = 0;
  while (rest > 0 && draft.status.kind !== "finished") {
    const inDeck = draft.players[seat].mainDeck.length;
    if (inDeck > 0) {
      const count = Math.min(rest, inDeck);
      performChain(draft, { kind: "takeFromMainDeck", seat, count, to }, ctx, chain, executed);
      rest -= count;
      continue;
    }
    repeats += 1;
    if (repeats > draft.victoryScore + 1) {
      throw new InternalEngineError(
        `Burn Out repeated ${repeats} times for ${seat} with no winner (432.3.a)`,
      );
    }
    performChain(draft, { kind: "burnOut", seat, first: false }, ctx, chain, executed);
  }
}

/* ---------------------------------------------------------------- */
/*  Rule interceptors                                               */
/* ---------------------------------------------------------------- */

const BURN_OUT_KIND = "rule:burnOut";

/**
 * Burn Out (432, 369.2): taking more cards to the hand than the Main Deck
 * holds becomes "take what there is" (432.1.a) and the Burn Out
 * (432.2.b–c), which carries the rest of the take and completes it once it
 * has happened (432.2.d, `completeAfterBurnOut`): the rest is planned from the
 * state after the Burn Out, not before. While the deck stays empty the action
 * burns out again (432.3), each further point irreplaceable (432.3.b) and
 * winning at once (432.3.c); the game's end abandons the action.
 *
 * Only draws for now: "put into trash" from the Main Deck (432.1.b) is out of
 * scope.
 */
registerReplacementKind(BURN_OUT_KIND, {
  applies: (event, state) =>
    event.kind === "takeFromMainDeck" &&
    event.to === "hand" &&
    event.count > state.players[event.seat].mainDeck.length,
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

/** The replacements the rules make, always active, after every effect (369.2). */
export const RULE_REPLACEMENTS: readonly ReplacementEffect[] = [
  { id: BURN_OUT_KIND, kind: BURN_OUT_KIND, timestamp: 0, sourceId: null, controller: null },
];
