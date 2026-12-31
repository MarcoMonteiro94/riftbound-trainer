/**
 * The Chain and Priority (307–313, 327–340): FEPR as first-class state.
 *
 * The Chain lives in `GameState.chain`: its items, who holds Priority and the
 * passes in sequence. After every reducer, `applyIntent` calls `settleChain`:
 * it runs the Outstanding Tasks (333–334), finalizes the Pending items oldest
 * first (337), resolving at once those that resolve immediately (337.2), and
 * then gives Priority to whoever 312.2 and 335 name (`awardPriority`). Pass and
 * Resolve (339–340) happen in the `passPriority` reducer.
 *
 * Items are abstract here: each one's `payload.type` names a handler in
 * `ctx.rules.itemTypes` (`EngineRules`, built in `rules.ts`) that finalizes
 * and resolves it. The rules travel with each call, never in module state, so
 * the result depends only on the state, the intent and the context. A resolution sets
 * `GameState.resolving`: nothing else may finalize or resolve meanwhile, and
 * Cleanups wait until it ends (158.3, 320–321). An effect that stops on a
 * decision (412) keeps its item on the chain with `resolving` set; once the
 * answer lets it end, `settleChain` finishes the resolution (`finishResolution`).
 *
 * In a Showdown, Priority with no chain goes to the player with Focus (335.1),
 * and when a chain closes Focus passes to the next player (346), unless a
 * triggered or Add ability opened it (346.1, `ChainState.openedBy`). In a 1v1
 * Duel the next player in turn order is the other seat.
 */

import { current, isDraft, type Draft } from "immer";
import { readable } from "./readable";
import { markCleanup, runTasks } from "./cleanup";
import type { CombatRules } from "./combat";
import type { DecisionContinuation } from "./decision-kinds";
import type { DeathHook } from "./damage";
import type { CostPayer, ExecutorFrame, StepEnv, StepHandler } from "./dsl/interpreter";
import { consumeOncePassives, delayedTriggers } from "./dsl/delayed";
import type { FinalizationHooks } from "./finalize";
import {
  attachPlayedMeta,
  flushTriggers,
  hasTriggeredAbilities,
  queueTriggers,
  releasePlayEffects,
  type PlayedCardMeta,
} from "./dsl/triggers";
import type { BattlefieldChoiceHandler, DecisionKind } from "./decisions";
import { InternalEngineError, type Reject } from "./errors";
import type { EffectProvider } from "./layers";
import type { ReplacementKind, ReplacementRuntime } from "./replacement";
import type { ScoringRules } from "./scoring";
import type { ShowdownRules } from "./showdown";
import type { StandardMoveRule } from "./standard-move";
import { passFocusOn } from "./showdown";
import { advanceTurnWalk, noteFinalizedDuringWalk } from "./turn";
import { cardPlayCountsBefore } from "./turn-counters";
import { recordTurnEvents } from "./turn-counters";
import {
  opponentOf,
  SEATS,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ChainItemId,
  type ChainItemOrigin,
  type ChainItemPayload,
  type GameEvent,
  type GameState,
  type Location,
  type PlayOrigin,
  type PlayedVia,
  type Seat,
} from "./types";
import { locateCard, mintChainItemId, moveCard, type ZoneRef } from "./zones";
import { trashZoneFor } from "./trash";

/**
 * The effect of a spell when it resolves (359.3.d). The card goes to its
 * owner's Trash afterwards, by the chain (157).
 */
export type SpellResolver = (draft: Draft<GameState>, item: ChainItem, ctx: ChainContext) => void;

/**
 * The pluggable parts of the rules, passed with every call like `defs`
 * (`ReducerContext` → `ChainContext`). `rules.ts` builds them from pure
 * defaults (`DEFAULT_RULES`, `engineRules`).
 */
export interface EngineRules {
  /** 359.3.d, 401.1, 407.5: what resolving a spell does. */
  readonly resolveSpell: SpellResolver;
  /**
   * The hooks of the finalization pipeline (`finalize.ts`): choices (355,
   * 402) and total cost (356, 403). None by default.
   */
  readonly finalization: FinalizationHooks;
  /**
   * Ask Move Destinations as the effect resolves instead of as it is played
   * (355.4): only to rebuild a stored match recorded that way
   * (`MatchSession.fromPersisted`).
   */
  readonly destinationsAtResolution?: true;
  /** The Chain Item types, by `payload.type`. */
  readonly itemTypes: Readonly<Record<string, ChainItemHandler>>;
  /**
   * The `EFFECT_PROVIDERS` of #24: derive the continuous effects of passive
   * abilities from the board (`layers.ts`). Empty until Phase 3 fills it.
   */
  readonly effectProviders: readonly EffectProvider[];
  /** The hooks of a Combat (466.2.b, 466.2.d, 467). */
  readonly combat: CombatRules;
  /**
   * 144.4: the Origin → Destination pairs a Standard Move allows
   * (`STANDARD_MOVE_DESTINATIONS` by default; Ganking adds one, 144.4.c).
   */
  readonly standardMoveDestinations: readonly StandardMoveRule[];
  /** The kinds of pending decision (412), by name (`PendingDecision.kind`). */
  readonly decisionKinds: Readonly<Record<string, DecisionKind>>;
  /**
   * What a decision of the DSL kinds (`decision-kinds.ts`) continues with, by
   * `resume.continuation`: the DSL executor, resumed from its saved frame.
   */
  readonly decisionContinuations: Readonly<Record<string, DecisionContinuation>>;
  /** The DSL executor's action steps, by `Step.kind` (`dsl/interpreter.ts`). */
  readonly stepHandlers: Readonly<Record<string, StepHandler>>;
  /** Pays the cost inside an instruction (`payToDo`, 204.3). */
  readonly costPayer: CostPayer;
  /**
   * #787: whether `equipment` can pay an Equip cost through Weaponmaster for
   * the source Unit of `env` (821.1.c). Used when finalizing a `payableEquip`
   * choice; absent keeps every matching Equipment offerable.
   */
  readonly weaponmasterEquipPayable?: (
    state: GameState,
    equipment: CardInstanceId,
    env: StepEnv,
    item: ChainItem,
  ) => boolean;
  /** What a `chooseBattlefield` decision continues with, by `resume.purpose`. */
  readonly battlefieldChoices: Readonly<Record<string, BattlefieldChoiceHandler>>;
  /** The kinds of replacement effect (367), by name (`ReplacementEffect.kind`). */
  readonly replacementRuntime?: ReplacementRuntime;
  readonly replacementKinds: Readonly<Record<string, ReplacementKind>>;
  /** The hooks of a Showdown ("start of showdown" effects, Phase 3). */
  readonly showdown: ShowdownRules;
  /** The Conquer and Hold abilities a Score triggers (473.2, Phase 3). */
  readonly scoring: ScoringRules;
  /**
   * The hooks a kill runs right before the unit leaves the board
   * (429.1.a.1.b): Deathknell (808) by default. Optional so a hand-built
   * `EngineRules` needs none; absent, a kill runs `ON_DEATH_HOOKS` (none).
   */
  readonly onDeath?: readonly DeathHook[];
  /**
   * #1313: true only on the `dry` path of `legalIntents`/`checkIntent`: the
   * resulting state is discarded, so finalization may run its trial straight
   * on the throwaway draft instead of previewing in a copy and running again.
   */
  readonly dryCheck?: boolean;
}

export interface ChainContext {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  /** Where finalizing and resolving push the events they produce. */
  readonly events: GameEvent[];
  /**
   * How many events at the start of `events` `settleChain` already recorded
   * into the turn counters. Used to know the unrecorded `cardPlayed` events of
   * the current batch when snapshotting a play's ordinal (420.4.a).
   */
  recordedEvents?: number;
}

/** How the engine finalizes and resolves one type of Chain Item. */
export interface ChainItemHandler {
  /**
   * 337.1: complete the steps of playing the item until it is Finalized
   * (targets, costs). Optional: by default finalizing only changes the status.
   * "waiting": it asked for a decision and stays Pending (the next finalize
   * goes on from there); "removed": it took itself off the chain without
   * being Finalized (403.4).
   */
  readonly finalize?: (
    draft: Draft<GameState>,
    item: Draft<ChainItem>,
    ctx: ChainContext,
  ) => void | "waiting" | "removed";
  /**
   * Before `finalize`, outside it: a choice the player makes when the item
   * is finalized (383.3.a–b: a trigger's "you may" and its cost). "waiting"
   * when it asked a decision (412): the item stays Pending until the answer,
   * which may also remove it (`removeFromChain`). Optional: ready by default.
   */
  readonly prepare?: (
    draft: Draft<GameState>,
    item: ChainItem,
    ctx: ChainContext,
  ) => "ready" | "waiting";
  /**
   * 337.2: a Unit or Gear resolves as soon as it is finalized. Afterwards the
   * newest item's controller gains Priority (340.4). Add abilities never become
   * chain items (430.2: they resolve at once and Priority does not pass).
   */
  readonly resolvesImmediately?: (state: GameState, item: ChainItem) => boolean;
  /**
   * 340.1: execute the item's effects. A card item whose card is still on the
   * chain afterwards goes to its owner's Trash (a spell, 108.2).
   */
  readonly resolve: (draft: Draft<GameState>, item: ChainItem, ctx: ChainContext) => void;
}

/**
 * Where the card of `item` goes when it leaves the chain without becoming a
 * permanent (a spell that resolves, 359.3.d, or is Countered, 426.1.a.1): its
 * owner's Trash. A spell played through Flow goes to the Banishment instead
 * (829.1.b: "Then banish it", a delayed replacement of leaving the chain,
 * 829.1.b.1). It is a special case of the resolver, not of the replacement engine (F2):
 * if another replacement can compete with it (372), this is where it must change.
 */
export function chainExitZone(
  item: Pick<ChainItem, "playedVia" | "afterPlay">,
  owner: Seat,
): ZoneRef {
  if (item.afterPlay === "recycle") return { zone: "mainDeck", seat: owner, position: "bottom" };
  if (item.afterPlay === "banish" || item.playedVia === "flow") {
    return { zone: "banishment", seat: owner };
  }
  return { zone: "trash", seat: owner };
}

function handlerFor(item: ChainItem, { rules }: ChainContext): ChainItemHandler {
  const type = item.payload.type;
  const handler = Object.hasOwn(rules.itemTypes, type) ? rules.itemTypes[type] : undefined;
  if (!handler) throw new InternalEngineError(`No handler for chain item type ${type}`);
  return handler;
}

/* ---------------------------------------------------------------- */
/*  States of the Turn (307–310)                                    */
/* ---------------------------------------------------------------- */

export interface TurnStateKind {
  /** Showdown (true) or Neutral (308, 343): a Showdown or Combat is ongoing. */
  readonly showdown: boolean;
  /** Open, or Closed while a Chain exists (309.1). */
  readonly open: boolean;
}

export function turnState(state: GameState): TurnStateKind {
  return { showdown: state.showdown !== null, open: state.chain.items.length === 0 };
}

/* ---------------------------------------------------------------- */
/*  Adding and finalizing (329, 337)                                */
/* ---------------------------------------------------------------- */

/** A Chain Item about to be added: the engine sets its id and status. */
export interface NewChainItem {
  readonly kind: "card" | "ability";
  readonly controller: Seat;
  /** For a `card` item, the card to put on the chain (it gets a new id, 124). */
  readonly sourceId?: CardInstanceId;
  /** The token is created directly on the Chain (440.2.c). */
  readonly createdToken?: true;
  readonly payload: ChainItemPayload;
  /** A triggered or Add ability (346.1); omitted for a card played or an ability activated. */
  readonly origin?: ChainItemOrigin;
  /** For an `ability` item: the ability of the source's definition. */
  readonly abilityId?: string;
  /** For an `ability` item: the frame its effect runs with. */
  readonly frame?: ExecutorFrame;
  /** For an Add ability: Priority and the passes to give back when it ends (430.2). */
  readonly addRestore?: ChainItem["addRestore"];
  /** For a card played from the Trash or the Banishment (`ChainItem.playedVia`). */
  readonly playedVia?: PlayedVia;
  /** Where a card played by an effect goes when it leaves the chain (`ChainItem.afterPlay`). */
  readonly afterPlay?: "recycle" | "banish";
}

/**
 * Add a Pending item to the Chain and return its id. A card item moves its
 * card into the chain zone. Adding restarts the pass sequence (339.1) and
 * marks a Cleanup (319.3), plus the Open→Closed transition when the Chain was
 * empty (319.1). In a Showdown, playing a card or activating an ability (an
 * item with no `origin`) also restarts the sequence of Focus passes (347.2.a,
 * 348). Who may add an item is the caller's check.
 */
export function pushPending(draft: Draft<GameState>, item: NewChainItem): ChainItemId {
  const chain = draft.chain;
  const wasOpen = chain.items.length === 0;
  if (item.kind === "card" && !item.createdToken) {
    if (item.sourceId === undefined) {
      throw new InternalEngineError("A card chain item needs the card as sourceId");
    }
    moveCard(
      draft,
      item.sourceId,
      { zone: "chain", payload: item.payload },
      { controller: item.controller },
    );
  } else {
    chain.items.push({
      id: mintChainItemId(draft),
      kind: item.kind,
      controller: item.controller,
      status: "pending",
      ...(item.sourceId === undefined ? {} : { sourceId: item.sourceId }),
      payload: item.payload,
      ...(item.abilityId === undefined ? {} : { abilityId: item.abilityId }),
      ...(item.frame === undefined ? {} : { frame: copyFrame(item.frame) }),
    } as Draft<ChainItem>);
  }
  if (item.origin !== undefined) chain.items.at(-1)!.origin = item.origin;
  if (item.playedVia !== undefined) chain.items.at(-1)!.playedVia = item.playedVia;
  if (item.afterPlay !== undefined) chain.items.at(-1)!.afterPlay = item.afterPlay;
  if (item.addRestore !== undefined) {
    chain.items.at(-1)!.addRestore = {
      priority: item.addRestore.priority,
      passes: [...item.addRestore.passes],
    };
  }
  if (wasOpen) {
    if (item.origin === undefined) delete chain.openedBy;
    else chain.openedBy = item.origin;
  }
  chain.passes = [];
  if (draft.showdown !== null && item.origin === undefined) draft.showdown.focusPasses = [];
  if (wasOpen) markCleanup(draft, "openClosedTransition");
  markCleanup(draft, "chainItemAdded");
  return chain.items.at(-1)!.id;
}

/**
 * 337: finalize the oldest Pending item (337.1.b) through its handler and
 * return it, or null when nothing is Pending. An item whose handler waits on
 * a decision stays Pending; one it removes (403.4) never becomes Finalized. Marks a Cleanup (319.4). An item
 * that resolves immediately (337.2) resolves here. When nothing is left
 * Pending, the controller of the newest item gains Priority (337.4, 312.2.c).
 */
export function finalizeOldest(draft: Draft<GameState>, ctx: ChainContext): ChainItem | null {
  assertNotResolving(draft, "finalize");
  const item = draft.chain.items.find((candidate) => candidate.status === "pending");
  if (!item) return null;
  const handler = handlerFor(item, ctx);
  const before = snapshot(item);
  const outcome = handler.finalize?.(draft, item, ctx);
  if (outcome === "waiting") return before;
  if (outcome === "removed") {
    afterChainChange(draft);
    return before;
  }
  item.status = "finalized";
  // 812.1.c: a card Finalized by its controller this turn.
  if (item.kind === "card" && draft.cards[item.sourceId!]?.token !== true) {
    draft.finalizedThisTurn[item.controller].push(item.sourceId!);
  }
  // An activated ability (not a triggered or reflexive one) Finalized this turn.
  if (item.kind === "ability" && item.origin !== "triggered" && item.abilityId !== undefined) {
    draft.activatedAbilitiesThisTurn[item.controller].push({
      sourceId: item.sourceId ?? null,
      abilityId: item.abilityId,
    });
  }
  markCleanup(draft, "chainItemFinalized");
  const finalized = snapshot(item);

  if (handler.resolvesImmediately?.(draft as GameState, finalized)) {
    // 337.2, 430.2.a: resolves at once and Priority does not pass.
    if (!resolveItem(draft, finalized.id, ctx)) return finalized;
  }
  afterChainChange(draft);
  return finalized;
}

/**
 * Take an ability item off the chain without resolving it (405.2: a trigger
 * whose cost was declined, or that could not make its choices; not a
 * Counter). Marks the Cleanups of 319.5 and, when the chain empties, 319.1;
 * an emptied chain passes Focus as when it closes by resolving (346, 346.1).
 */
export function removeFromChain(
  draft: Draft<GameState>,
  id: ChainItemId,
  ctx: Pick<ChainContext, "events">,
): void {
  const index = draft.chain.items.findIndex((candidate) => candidate.id === id);
  const item = draft.chain.items[index];
  if (!item) throw new InternalEngineError(`removeFromChain: no item ${id}`);
  if (item.kind !== "ability") {
    throw new InternalEngineError(`removeFromChain: ${id} is a card; it must leave with its card`);
  }
  draft.chain.items.splice(index, 1);
  markCleanup(draft, "chainItemRemoved");
  if (draft.chain.items.length === 0) {
    markCleanup(draft, "openClosedTransition");
    const openedBy = draft.chain.openedBy;
    delete draft.chain.openedBy;
    if (draft.showdown?.focus != null && openedBy === undefined) passFocusOn(draft, ctx.events);
  }
  afterChainChange(draft);
}

/* ---------------------------------------------------------------- */
/*  Resolving (340)                                                 */
/* ---------------------------------------------------------------- */

/**
 * 340.1: resolve the newest Finalized item. Called once every player has
 * passed in sequence (339.1), with nothing Pending. Afterwards the chain is
 * either empty (Open, 340.2) or its newest item's controller gains Priority
 * (340.4).
 */
export function resolveNewest(draft: Draft<GameState>, ctx: ChainContext): void {
  assertNotResolving(draft, "resolve");
  const items = draft.chain.items;
  if (items.some((item) => item.status === "pending")) {
    throw new InternalEngineError("resolveNewest: there are Pending items to finalize first");
  }
  const newest = items.at(-1);
  if (!newest) throw new InternalEngineError("resolveNewest: the chain is empty");
  if (resolveItem(draft, newest.id, ctx)) afterChainChange(draft);
}

/**
 * Resolve one Finalized item with `resolving` set (320–321). Returns false
 * when its effect stopped on a decision (412): the item stays on the chain,
 * still resolving, and `settleChain` finishes it once the answer lets the
 * effect end. Otherwise the resolution is finished here (`finishResolution`).
 */
function resolveItem(draft: Draft<GameState>, id: ChainItemId, ctx: ChainContext): boolean {
  assertNotResolving(draft, "resolve");
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (item?.status !== "finalized") {
    throw new InternalEngineError(`resolveItem: ${id} is not a Finalized item on the chain`);
  }
  const resolved = snapshot(item);
  const sourceCard =
    item.kind === "card" && item.sourceId !== undefined ? draft.cards[item.sourceId] : undefined;
  const eventStart = ctx.events.length;
  draft.resolving = true;
  draft.chain.resolvingItem = id;
  handlerFor(resolved, ctx).resolve(draft, resolved, ctx);
  if (draft.pendingDecision !== null && draft.status.kind !== "finished") return false;
  finishResolution(draft, ctx, {
    item: resolved,
    ...(sourceCard === undefined ? {} : { defId: sourceCard.defId }),
    token: sourceCard?.token === true,
    eventStart,
  });
  return true;
}

/** What finishing a resolution keeps to emit its `cardResolved` event (420.4.a). */
interface FinishingPlay {
  readonly item: ChainItem;
  readonly defId?: string;
  readonly token: boolean;
  /** Index in `ctx.events` where this resolution's own events begin. */
  readonly eventStart: number;
}

/**
 * End the resolution of `ChainState.resolvingItem`: clear `resolving`, move a
 * card still on the chain to its owner's Trash (a spell, 359.3.d, 108.2: a new
 * object, 124), take the item off the chain (340.1, 407.5) and mark the
 * Cleanups of 319.5 and, when the chain empties, 319.1. When the chain
 * empties during a Showdown, Focus passes to the next player (346, 340.2.a):
 * the next after the holder, who has not changed since the chain opened. Not
 * when a triggered or Add ability opened the chain (346.1,
 * `ChainState.openedBy`, which is cleared with the chain).
 */
function finishResolution(
  draft: Draft<GameState>,
  ctx: ChainContext,
  finishing?: FinishingPlay,
): ChainItem["addRestore"] | undefined {
  const id = draft.chain.resolvingItem;
  if (id === undefined) throw new InternalEngineError("finishResolution: nothing is resolving");
  const workingItem = draft.chain.items.find((candidate) => candidate.id === id);
  if (finishing === undefined && workingItem?.kind === "card") {
    const sourceCard =
      workingItem.sourceId === undefined ? undefined : draft.cards[workingItem.sourceId];
    if (sourceCard !== undefined) {
      finishing = {
        item: snapshot(workingItem),
        defId: sourceCard.defId,
        token: sourceCard.token === true,
        eventStart: ctx.events.length,
      };
    }
  }
  draft.resolving = false;
  delete draft.chain.resolvingItem;

  // A unit or gear already left the chain with its card (359.2).
  let exitCardId: CardInstanceId | undefined;
  if (
    workingItem?.kind === "card" &&
    locateCard(draft as GameState, workingItem.sourceId!)?.zone === "chain"
  ) {
    const old = workingItem.sourceId!;
    const card = draft.cards[old]!;
    const baseTo = chainExitZone(workingItem, card.owner);
    const to: ZoneRef =
      baseTo.zone === "trash" &&
      trashZoneFor(draft as GameState, ctx.defs, ctx.rules.effectProviders, card.owner) ===
        "banishment"
        ? { zone: "banishment", seat: card.owner }
        : baseTo;
    const moved = moveCard(draft, old, to, {
      events: ctx.events,
      ...(to.zone === "banishment"
        ? {
            onArrival: (banishedId) =>
              ctx.events.push({
                kind: "banished",
                card: old,
                owner: card.owner,
                banishedId,
                by: workingItem.controller,
              }),
          }
        : {}),
    });
    exitCardId = moved;
    followSource(draft, old, moved);
  }
  const restore =
    workingItem?.addRestore === undefined ? undefined : snapshot(workingItem).addRestore;
  const index = draft.chain.items.findIndex((candidate) => candidate.id === id);
  if (index >= 0) draft.chain.items.splice(index, 1);

  markCleanup(draft, "chainItemRemoved");
  if (draft.chain.items.length === 0) {
    markCleanup(draft, "openClosedTransition");
    const openedBy = draft.chain.openedBy;
    delete draft.chain.openedBy;
    if (draft.showdown?.focus != null && openedBy === undefined) passFocusOn(draft, ctx.events);
  }
  if (finishing !== undefined && finishing.item.kind === "card" && finishing.defId !== undefined) {
    emitCardResolved(draft, ctx, finishing, finishing.defId, exitCardId);
  }
  return restore;
}

/** The card's id after its resolution (a play makes a new object when it changes zones, 124). */
function playedCardIdAfter(
  events: readonly GameEvent[],
  from: number,
  oldId: CardInstanceId,
  state: GameState,
): CardInstanceId {
  for (let index = events.length - 1; index >= from; index -= 1) {
    const event = events[index]!;
    if (event.kind === "playedCardEntered" && event.source === oldId) return event.card;
  }
  for (let index = events.length - 1; index >= from; index -= 1) {
    const event = events[index]!;
    if (event.kind === "banished" && event.card === oldId) return event.banishedId;
    if (event.kind === "returnedToHand" && event.card === oldId) return event.handId;
    if (event.kind === "unitKilled" && event.unit === oldId) return event.trashId;
  }
  if (Object.hasOwn(state.cards, oldId)) return oldId;
  return oldId;
}

function playedOriginOf(payload: unknown): PlayOrigin | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const value = (payload as { readonly playedFrom?: unknown }).playedFrom;
  return value === "hand" ||
    value === "championZone" ||
    value === "facedown" ||
    value === "trash" ||
    value === "banishment" ||
    value === "mainDeck"
    ? value
    : undefined;
}

function playedLocationOf(payload: unknown): Location | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const value = (payload as { readonly location?: unknown }).location;
  if (typeof value !== "object" || value === null || !("kind" in value)) return undefined;
  const location = value as { kind?: unknown; seat?: unknown; id?: unknown };
  if (location.kind === "base" && (location.seat === "p1" || location.seat === "p2")) {
    return { kind: "base", seat: location.seat };
  }
  if (location.kind === "battlefield" && typeof location.id === "string") {
    return { kind: "battlefield", id: location.id as CardInstanceId };
  }
  return undefined;
}

/** 420.4.a: emit the internal trigger-timing event once the card resolved (never if Countered). */
function emitCardResolved(
  draft: Draft<GameState>,
  ctx: ChainContext,
  finishing: FinishingPlay,
  defId: string,
  exitCardId: CardInstanceId | undefined,
): void {
  const item = finishing.item;
  const oldId = item.sourceId;
  if (oldId === undefined) return;
  const cardId =
    exitCardId ?? playedCardIdAfter(ctx.events, finishing.eventStart, oldId, draft as GameState);
  const payload = item.payload as unknown;
  const origin = playedOriginOf(payload);
  const location = playedLocationOf(payload);
  const hiddenAtValue =
    typeof payload === "object" && payload !== null
      ? (payload as { readonly hiddenAt?: unknown }).hiddenAt
      : undefined;
  const frame = item.frame;
  const chosen = Object.values(frame?.targets ?? {}).flat() as CardInstanceId[];
  const playCountsBefore =
    item.playCountsBefore ??
    cardPlayCountsBefore(
      draft as GameState,
      item.controller,
      ctx.defs,
      ctx.events,
      ctx.recordedEvents,
      item.id,
    );
  const meta: PlayedCardMeta = {
    card: cardId,
    defId,
    token: finishing.token,
    ...(origin === undefined ? {} : { origin }),
    ...(location === undefined ? {} : { location }),
    ...(typeof hiddenAtValue === "string" ? { hiddenAt: hiddenAtValue as CardInstanceId } : {}),
    ...(item.paidCost === undefined ? {} : { paidCost: item.paidCost }),
    chosen,
    ...(frame?.bindings === undefined ? {} : { frameBindings: frame.bindings }),
    ...(frame?.paidAdditional === undefined ? {} : { paidAdditional: [...frame.paidAdditional] }),
    playCountsBefore,
  };
  const event: GameEvent = {
    kind: "cardResolved",
    seat: item.controller,
    card: cardId,
    defId,
    item: item.id,
    ...(item.playedVia === undefined ? {} : { playedVia: item.playedVia }),
    ...(origin === undefined ? {} : { origin }),
  };
  ctx.events.push(attachPlayedMeta(event, meta));
}

/**
 * The items the resolving card created (Reflexive Triggers, 389.1) name it as
 * their source: they follow it to the Trash under its new id (124), so "this"
 * reads the card where it went (388.4's example plays it from the Trash).
 */
function followSource(draft: Draft<GameState>, from: CardInstanceId, to: CardInstanceId): void {
  for (const other of draft.chain.items) {
    if (other.sourceId !== from) continue;
    other.sourceId = to;
    if (other.frame?.source === from) other.frame.source = to;
  }
}

/**
 * After a finalize or a resolution: restart the pass sequence and, with
 * nothing Pending left on a non-empty chain, give Priority to the controller
 * of the newest item (337.4, 340.4). An empty chain leaves Priority to
 * `awardPriority` (340.2, 312.2.a).
 */
function afterChainChange(draft: Draft<GameState>): void {
  const chain = draft.chain;
  chain.passes = [];
  if (chain.items.some((item) => item.status === "pending")) return;
  chain.priority = chain.items.at(-1)?.controller ?? null;
}

/* ---------------------------------------------------------------- */
/*  Priority (311–312, 335) and the FEPR loop                       */
/* ---------------------------------------------------------------- */

/**
 * Give Priority to whoever the rules name now. Nobody has it while a Task is
 * Outstanding, a trigger waits to go on the chain or a decision is pending,
 * an item is Pending or one is resolving (335, 337), nor outside
 * a game in progress. With no chain, the player with Focus gets it during a
 * Showdown (335.1), and otherwise the Turn Player in their Main Phase
 * (312.2.a, 335). With a chain and nobody holding it, the controller of
 * the newest item gets it (312.2.c, 340.4); otherwise the holder keeps it.
 */
export function awardPriority(draft: Draft<GameState>): void {
  const chain = draft.chain;
  if (
    draft.status.kind !== "playing" ||
    draft.resolving ||
    draft.pendingTasks.length > 0 ||
    draft.pendingDecision !== null ||
    draft.pendingTriggers.length > 0 ||
    chain.items.some((item) => item.status === "pending")
  ) {
    chain.priority = null;
    return;
  }
  if (chain.items.length === 0) {
    chain.passes = [];
    if (draft.showdown !== null) chain.priority = draft.showdown.focus;
    else chain.priority = draft.turn.phase === "main" ? draft.turn.turnPlayer : null;
    return;
  }
  chain.priority ??= chain.items.at(-1)!.controller;
}

/** `settleChain` gives up past this many steps: something keeps triggering itself. */
export const MAX_SETTLE_ITERATIONS = 1000;

export interface SettleContext {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  /**
   * What happened before the call (the intent's reducer): its events and the
   * state before them, so what they trigger is queued (383.1–383.2) and an
   * object that left the board looks back (383.2.c.3).
   */
  readonly prior?: { readonly events: readonly GameEvent[]; readonly before: GameState };
}

/** Empower records its triggers at the status transition inside the effect. */
function unsettledEvents(events: readonly GameEvent[]): GameEvent[] {
  return events.filter((event) => event.kind !== "becameEmpowered");
}

/**
 * Run Tasks before FEPR (334): first finish a resolution whose effect was
 * waiting on the decision just answered, then Outstanding Tasks, then put the
 * pending triggers on the chain (383.3, `dsl/triggers.ts`), then finalize one
 * Pending item and repeat (334.2.a, 337.3), until none is left; then award
 * Priority. Every step's events are matched against the triggered abilities
 * (`queueTriggers`). Returns the events produced. While a resolution waits on
 * a decision it only leaves the queued Tasks and triggers for later (321,
 * 402.2).
 */
export function settleChain(
  draft: Draft<GameState>,
  { defs, rules, prior }: SettleContext,
): GameEvent[] {
  const events: GameEvent[] = [];
  const ctx: ChainContext = { defs, rules, events, recordedEvents: 0 };
  // A Delayed Trigger may be created on the way, so this is asked again each step.
  const printed = hasTriggeredAbilities(defs);
  const watching = () => printed || delayedTriggers(draft as GameState).length > 0;
  if (prior !== undefined) {
    const priorEvents = unsettledEvents(prior.events);
    recordTurnEvents(draft, priorEvents, defs, prior.before);
    consumeOncePassives(draft, priorEvents, defs, rules);
    if (watching() || delayedTriggers(prior.before).length > 0) {
      queueTriggers(draft, priorEvents, prior.before, ctx);
    }
    ctx.recordedEvents = events.length;
  }
  for (let iterations = 1; ; iterations += 1) {
    if (iterations > MAX_SETTLE_ITERATIONS) {
      throw new InternalEngineError(
        `The chain did not settle after ${MAX_SETTLE_ITERATIONS} steps (triggers feeding each other?)`,
      );
    }
    // The state before this step, for the look-back of 383.2.c.3. A plain
    // snapshot is enough and much cheaper than `current` on the bot loop (#471).
    const watchedBefore = watching();
    const before = readable(draft) as GameState;
    const from = events.length;
    const progressed = settleStep(draft, ctx);
    const stepEvents = unsettledEvents(events.slice(from));
    recordTurnEvents(draft, stepEvents, defs, before);
    ctx.recordedEvents = events.length;
    consumeOncePassives(draft, stepEvents, defs, rules);
    const triggered =
      watchedBefore || watching() ? queueTriggers(draft, stepEvents, before, ctx) : 0;
    if (!progressed && triggered === 0) break;
  }
  // Nobody has Priority while an item resolves (321, 335).
  awardPriority(draft);
  // `cardResolved` is an internal trigger-timing event, not part of the public stream.
  return events.filter((event) => event.kind !== "cardResolved");
}

/** One step of `settleChain`; false when there is nothing left to do now. */
function settleStep(draft: Draft<GameState>, ctx: ChainContext): boolean {
  if (resumedResolutionEnded(draft)) {
    // The answer let a suspended effect end (412): its item leaves now. An
    // Add gives Priority and the passes back as they were (430.2).
    const restore = finishResolution(draft, ctx);
    if (restore !== undefined && draft.chain.items.length > 0) {
      draft.chain.priority = restore.priority;
      draft.chain.passes = [...restore.passes];
    } else {
      afterChainChange(draft);
    }
  }
  ctx.events.push(...runTasks(draft, { defs: ctx.defs, rules: ctx.rules }));
  if (draft.resolving || draft.pendingDecision !== null || draft.status.kind === "finished") {
    return false;
  }
  // 334–336, 383.3: triggers go on the chain before anyone gains Priority.
  if (flushTriggers(draft, ctx)) return true;
  const oldest = draft.chain.items.find((item) => item.status === "pending");
  if (!oldest) {
    // 334–336: the turn walk goes on only once its step's chain is gone and
    // no Showdown or Combat is ongoing (335).
    if (draft.chain.items.length > 0 || draft.pendingTasks.length > 0) return false;
    if (draft.showdown !== null) return false;
    return advanceTurnWalk(draft, ctx);
  }
  const ready = handlerFor(oldest, ctx).prepare?.(draft, snapshot(oldest), ctx) ?? "ready";
  if (ready === "waiting") return true;
  const finalized = finalizeOldest(draft, ctx);
  if (finalized !== null) {
    releasePlayEffects(draft, finalized);
    noteFinalizedDuringWalk(draft);
  }
  return true;
}

/**
 * An item was resolving, waiting on a decision, and nothing is pending now.
 * The contract: whatever asks during a resolution (the DSL executor) keeps
 * asking until its effect ends, so no pending decision means it ended.
 */
function resumedResolutionEnded(draft: Draft<GameState>): boolean {
  return (
    draft.resolving &&
    draft.chain.resolvingItem !== undefined &&
    draft.pendingDecision === null &&
    draft.status.kind !== "finished"
  );
}

/**
 * 339: `seat` passes Priority. When every player has passed in sequence, the
 * newest item resolves (340); otherwise the next player in turn order (in a
 * Duel, the other seat) gains Priority (339.2, 312.2.d). The caller has
 * checked that `seat` holds Priority.
 */
export function passPriority(draft: Draft<GameState>, seat: Seat, ctx: ChainContext): void {
  const chain = draft.chain;
  if (!chain.passes.includes(seat)) chain.passes.push(seat);
  if (SEATS.every((s) => chain.passes.includes(s))) {
    resolveNewest(draft, ctx);
    return;
  }
  chain.priority = opponentOf(seat);
}

/** Reject a Discretionary Action from a player without Priority (312.1). */
export function assertPriority(state: GameState, seat: Seat, reject: Reject): void {
  if (state.chain.priority !== seat) {
    const holder = state.chain.priority ?? "nobody";
    reject("no_priority", `${seat} does not have Priority (${holder} has it)`);
  }
}

function assertNotResolving(draft: Draft<GameState>, action: string): void {
  if (draft.resolving) {
    throw new InternalEngineError(`Cannot ${action} a chain item while another is resolving (321)`);
  }
}

/** A plain copy of a frame, so the state never shares it with the caller. */
function copyFrame(frame: ExecutorFrame): ExecutorFrame {
  return JSON.parse(JSON.stringify(frame)) as ExecutorFrame;
}

/** A plain copy of a draft item, safe to keep after the draft changes or `produce` ends. */
function snapshot(item: Draft<ChainItem>): ChainItem {
  // An item pushed in this same draft is still a plain object, not a draft.
  return (isDraft(item) ? current(item) : item) as ChainItem;
}
