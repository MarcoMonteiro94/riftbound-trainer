/**
 * Triggered abilities (382–386): "when X, do Y".
 *
 * `collectTriggers` matches the events of a step against the triggered
 * abilities active then (384–385) and returns the ones that trigger. The
 * condition is read after the event (383.2.c), on the state right after it;
 * an object that left the board in the event sees it from where it was
 * (look-back, 383.2.c.3), so it is read on the state right before.
 *
 * The chain (`settleChain`) keeps what triggered in `GameState.pendingTriggers`
 * and puts it on the chain before anyone gains Priority (334–336), never while
 * an item resolves (402.2: the resolution goes on; 321: nothing new enters the
 * chain meanwhile). The Turn Player's go first, then the other player's
 * (383.3.d.1); a player with two or more orders them (`orderItems`,
 * 383.3.d), and the last one put on the chain resolves first. Each becomes a
 * Pending `PLAY_ABILITY` item (383.3, `origin: "triggered"`): the choices of
 * the finalization pipeline (355, 402), then, when it is finalized, its
 * "you may" and its base cost at its start (383.3.a–b, 404.1.b) in one
 * `yesNo`. Declining removes it from the chain (405.2: not a Counter).
 *
 * A Play Effect (383.4.a: "when you play me") triggers on its own card's
 * `cardPlayed`, while the card is on the chain, and goes on the chain once
 * the card is Finalized: after a unit or gear entered the board, naming the
 * permanent. Limits ("once each turn", "N times", 383.3.e, 386) count in
 * `GameState.abilityUses` when the ability triggers.
 *
 * The turn walk (`turn.ts`) runs stage by stage inside `settleChain`: what
 * triggers in a step of it (Ending, Expiration, Beginning, Scoring…) goes on
 * the chain and resolves in that step (383.3.c), and its "once each turn"
 * counts in the turn it triggered in (386.3). A trigger's Rune Pool cost may
 * be paid by activating runes while answering its `yesNo` (`decide`'s
 * `payWith`, 430.3), so "yes" is viable when the pool plus the runes can pay
 * (`canonicalPayment`).
 *
 * Known limits: the events of one step (a whole reducer, one Task or one
 * stage of the turn walk) are read on the state at its end, not right after
 * each one.
 *
 * Keywords that trigger (Deathknell, Vision, Temporary, Deploy) are abilities derived
 * from the object's keywords (`keyword-triggers.ts`): Vision, Temporary
 * and Deploy are matched here like printed ones, Deathknell is queued by its death hook.
 * Such a trigger carries its ability (`PendingTrigger.ability`, then the
 * item's payload), since a granted keyword may be gone when it resolves.
 *
 * Delayed Triggers (391.2, `delayed.ts`) are matched here too, after the
 * printed ones of each event, with the bindings their creating effect had
 * (359.3.f.3.a); they need no source on the board (393). A `once` one
 * triggers at most once and then ends.
 *
 * Not here: reflexive triggers (`reflexive.ts`) and "activate" a named
 * trigger without its event (383.4.g).
 */

import { castDraft, produce, type Draft } from "immer";
import { canonicalJson } from "../hash";
import { pushPending, removeFromChain, type ChainContext, type EngineRules } from "../chain";
import { askDecision } from "../decision-kinds";
import type { ResumeContext } from "../decisions";
import { IllegalIntentError, InternalEngineError, isIllegalIntentError } from "../errors";
import type { FinalizationEnv } from "../finalize";
import { keywordsOf } from "../keywords";
import { allEffects, getMight } from "../layers";
import { MIGHT_EFFECTS, TRIGGER_EFFECTS } from "../effect-filters";
import { canonicalPayment } from "../payment";
import { payCost, spendContext } from "../runes";
import { recordSpent } from "../turn-counters";
import {
  isUnitLike,
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type Cost,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type Location,
  type PendingTrigger,
  type PlayOrigin,
  type Seat,
  type TurnCardPlayCounts,
} from "../types";
import { readable } from "../readable";
import { trashZoneFor } from "../trash";
import { locateCard, locatorOf, moveCard, type CardLocation } from "../zones";
import { locationOf } from "../query";
import type { TriggeredAbility } from "./ability";
import { ABILITY_PLAYS_BINDING, TRIGGER_SUBJECT_BINDING, type TriggerCondition } from "./trigger";
import type { KeywordInstance } from "./keyword";
import { attachedAbilities, equipmentPlayEffects } from "./equipment";
import { dependentKeywordAbilities } from "./dependent-keywords";
import { grantedAbilitiesFrom } from "./granted";
import { COST_SPEND_BUFF_BINDING, spendBuffChoices, type CostExpr } from "./cost";
import {
  compare,
  evaluateCondition,
  matchesFilter,
  MIGHTY_THRESHOLD,
  objectsMatching,
  type BoundValue,
  type EvalContext,
} from "./evaluate";
import { isFreeCost, type ExecutorFrame, type StepEnv } from "./interpreter";
import { isKeywordTriggerSuppressed } from "../restrictions";
import { SHOW_OFF_BINDING } from "./keyword";
import {
  derivedAbilities,
  derivedKeywordOf,
  KEYWORD_TRIGGER_EVENTS,
  TRIGGERED_KEYWORDS,
} from "./keyword-triggers";
import { delayedEvalContext, delayedTriggers, removeDelayed, settleFreshDelayed } from "./delayed";
import {
  abilityUseKey,
  abilityUses,
  definitionsMayHavePassiveOp,
  isInactive,
  markAbilityUsed,
} from "./passives";
import { pushCarriedTrigger } from "./reflexive";
import {
  applyTurnEvent,
  cardPlayCountsAfter,
  cardPlayedCountForTrigger,
  cloneTurnCounters,
  countForTriggerOrdinal,
} from "../turn-counters";
import type { TurnCounters } from "../types";

/** The `payload.type` of an ability item (`play.ts`'s `PLAY_ABILITY`). */
const PLAY_ABILITY = "playAbility";

/**
 * 420.4.a: what the triggers of a card resolved need to keep reading about
 * the played card once it has left the Chain (cost paid, chosen targets, play
 * location, play-time bindings, the ordinal of its play). Carried privately on
 * the internal `cardResolved` event; never serialized to clients.
 */
export interface PlayedCardMeta {
  readonly card: CardInstanceId;
  readonly defId: string;
  readonly token: boolean;
  readonly origin?: PlayOrigin;
  readonly location?: Location;
  readonly hiddenAt?: CardInstanceId;
  readonly paidCost?: Cost;
  readonly chosen: readonly CardInstanceId[];
  readonly frameBindings?: Readonly<Record<string, BoundValue>>;
  readonly paidAdditional?: readonly string[];
  readonly playCountsBefore?: TurnCardPlayCounts;
}

const PLAYED_META = Symbol("rb.playedCardMeta");

export function attachPlayedMeta<E extends GameEvent>(event: E, meta: PlayedCardMeta): E {
  Object.defineProperty(event, PLAYED_META, {
    value: meta,
    enumerable: false,
    configurable: true,
  });
  return event;
}

export function playedMetaOf(event: GameEvent): PlayedCardMeta | undefined {
  return (event as unknown as Record<symbol, PlayedCardMeta | undefined>)[PLAYED_META];
}

/** The decision continuation that orders a player's triggers (383.3.d). */
export const TRIGGER_ORDER_CONTINUATION = "triggerOrder";

/** The decision continuation of a trigger's "you may" and cost (383.3.a–b). */
export const TRIGGER_COST_CONTINUATION = "triggerCost";

/** The decision continuation choosing the buffed object(s) a trigger's cost spends. */
export const TRIGGER_COST_BUFF_CONTINUATION = "triggerCostBuff";

/** The frame binding of the cards a trigger's "discard" cost discards. */
export const TRIGGER_COST_DISCARD_BINDING = "triggerCostDiscard";

/** The decision continuation choosing the card(s) a trigger's cost discards. */
export const TRIGGER_COST_DISCARD_CONTINUATION = "triggerCostDiscard";

/** An ability that triggered, before it gets its `PendingTrigger` id. */
export type TriggerMatch = Omit<PendingTrigger, "id"> & {
  /** The seat whose per-player limit was counted (absent for a shared limit). */
  readonly limitSeat?: Seat;
};

export interface CollectOptions {
  /**
   * The state right before the events: where the objects that left the board
   * in them are read from (look-back, 383.2.c.3). Without it nothing looks
   * back.
   */
  readonly before?: GameState;
  /** For Might and keywords in filters; the passives by default. */
  readonly rules?: Pick<EngineRules, "effectProviders">;
  /** Only these objects are read as sources (activating a unit's Conquer Effect). */
  readonly onlySources?: ReadonlySet<CardInstanceId>;
  /** Leave the Delayed Triggers out (they are not printed on a unit). */
  readonly skipDelayed?: true;
}

/* ---------------------------------------------------------------- */
/*  What an event is about                                          */
/* ---------------------------------------------------------------- */

/**
 * The engine's own bookkeeping, not game events a card can name: a trigger
 * on them would feed itself (a trigger put on the chain marks a Cleanup).
 * The script schema rejects them; here they never match.
 */
export const UNTRIGGERABLE_EVENTS: ReadonlySet<GameEvent["kind"]> = new Set([
  "cleanup",
  "playedCardEntered",
  "decisionRequested",
  "decided",
  "mulliganChosen",
]);

/** Events whose objects leave the board: their sources look back (383.2.c.3). */
const LEAVES_BOARD: ReadonlySet<GameEvent["kind"]> = new Set([
  "unitKilled",
  "banished",
  "returnedToHand",
  "leftBoard",
]);

/** The units at `battlefield` and the battlefield itself. */
function atBattlefield(state: GameState, battlefield: CardInstanceId): CardInstanceId[] {
  const bf = state.battlefields.find((candidate) => candidate.card === battlefield);
  return bf ? [...bf.units, bf.card] : [battlefield];
}

/**
 * The state a look-back (383.2.c.3) of `event` reads: `before`, plus a token
 * that was created and died within the same resolution, which `before` never
 * held and no later state keeps (186.1). Its `lookBack` puts it back where it
 * was. `before` itself when the event has nothing to add.
 */
function lookBackOf(event: GameEvent, before: GameState | undefined): GameState | undefined {
  if (before === undefined || event.kind !== "unitKilled" || event.lookBack === undefined) {
    return before;
  }
  const { card, where } = event.lookBack;
  if (Object.hasOwn(before.cards, card.id)) return before;
  return produce(before, (draft) => {
    draft.cards[card.id] = castDraft(card);
    if (where.zone === "base") draft.players[where.seat].base.push(card.id);
    else draft.battlefields[where.battlefield]![where.slot].push(card.id);
  });
}

/** Event-derived facts the trigger condition reads (`playOrigin`, `combatResult`, excess…). */
function eventFacts(event: GameEvent, state: GameState): Partial<EvalContext> {
  const battlefield =
    "battlefield" in event && typeof event.battlefield === "string"
      ? (event.battlefield as CardInstanceId)
      : undefined;
  const combat =
    battlefield !== undefined && state.showdown?.battlefield === battlefield
      ? state.showdown.combat
      : null;
  const last =
    battlefield !== undefined && state.lastCombat?.battlefield === battlefield
      ? state.lastCombat
      : null;
  type MutableFacts = {
    -readonly [
      K in
        | "eventOrigin"
        | "eventCombatResult"
        | "eventExcessDamage"
        | "eventAttacker"
        | "eventCardCount"
    ]?: EvalContext[K];
  };
  const facts: MutableFacts = {};
  if (
    (event.kind === "cardResolved" || event.kind === "cardPlayed") &&
    event.origin !== undefined
  ) {
    facts.eventOrigin = event.origin;
  }
  if (event.kind === "drew" || event.kind === "cardsDrawn") {
    facts.eventCardCount = event.cards.length;
  }
  if (event.kind === "combatEnded") {
    facts.eventCombatResult = event.result;
    if (event.excessDamage !== undefined) facts.eventExcessDamage = event.excessDamage;
  }
  if (event.kind === "combatDamageAssigned") {
    facts.eventExcessDamage = { p1: 0, p2: 0, [event.seat]: event.excessDamage };
  }
  const attacker =
    event.kind === "combatStarted" ? event.attacker : (combat?.attacker ?? last?.attacker);
  if (
    attacker !== undefined &&
    (event.kind === "scored" ||
      event.kind === "combatStarted" ||
      event.kind === "combatEnded" ||
      event.kind === "combatDamageAssigned")
  ) {
    facts.eventAttacker = attacker;
  }
  if (event.kind === "scored" && facts.eventExcessDamage === undefined) {
    const excess = combat !== null ? combat.excessDamage : last?.excessDamage;
    if (excess !== undefined) facts.eventExcessDamage = excess;
    else if (combat !== null) facts.eventExcessDamage = { p1: 0, p2: 0 };
  }
  return facts;
}

/** The objects `event` concerns, which a trigger's `filter` and `role` look at. */
function subjectsOf(event: GameEvent, after: GameState): readonly CardInstanceId[] {
  switch (event.kind) {
    case "cardResolved":
    case "cardPlayed":
      return [event.card];
    case "attached":
      return [event.unit];
    case "drew":
    case "cardsDrawn":
    case "discarded":
    case "burned":
    case "revealed":
    case "looked":
      return event.cards;
    case "runesChanneled":
      return event.runes;
    case "banished":
    case "returnedToHand":
      return [event.card];
    case "exhausted":
    case "readied":
    case "countersChanged":
    case "becameEmpowered":
      return [event.card];
    case "stunned":
    case "mightChanged":
    case "becameMighty":
      return [event.unit];
    case "unitKilled":
      return [event.unit];
    case "leftBoard":
      return [event.card];
    case "damageDealt":
      return [event.target];
    case "unitMoved":
    case "unitDesignated":
      return [event.unit];
    case "targeted":
      return event.targets;
    case "controllerChanged":
    case "recalled":
      return [event.card];
    case "runeActivated":
      return [event.rune];
    case "abilityActivated":
      return event.source === null ? [] : [event.source];
    case "unitsHealed":
      return event.units;
    case "scored":
      // 383.4.c–d: the units of the player who Scored, and the battlefield.
      return atBattlefield(after, event.battlefield).filter(
        (id) => after.cards[id]?.controller === event.seat || id === event.battlefield,
      );
    case "combatStarted":
      // 383.4.e–f: the units designated in the Combat, and the battlefield.
      return atBattlefield(after, event.battlefield);
    case "combatEnded":
      // 468.7: the surviving units at the battlefield (and the battlefield).
      return atBattlefield(after, event.battlefield);
    case "battlefieldControlLost":
    case "controlEstablished":
    case "showdownStaged":
    case "showdownStarted":
    case "focusPassed":
    case "showdownEnded":
    case "combatStaged":
    case "combatDamageAssigned":
    case "unitDesignated":
    case "finalPointDenied":
    case "cardHidden":
    case "hiddenRemoved":
      return [event.battlefield];
    default:
      return [];
  }
}

/** The player `event` is about ("when you …"), or null when there is none. */
function playerOf(event: GameEvent, after: GameState, before?: GameState): Seat | null {
  switch (event.kind) {
    case "turnStarted":
      return event.turnPlayer;
    case "phaseStarted":
      // A Duel alternates turns: an earlier turn of the same walk is the other player's.
      return event.turn === after.turn.number
        ? after.turn.turnPlayer
        : opponentOf(after.turn.turnPlayer);
    case "stepStarted":
      // The Ending steps of a turn the walk already left belong to the other player.
      return event.phase === "ending" && after.turn.phase !== "ending"
        ? opponentOf(after.turn.turnPlayer)
        : after.turn.turnPlayer;
    case "gameEnded":
      return event.winner;
    case "unitKilled":
      return before?.cards[event.unit]?.controller ?? event.owner;
    case "leftBoard":
      return before?.cards[event.card]?.controller ?? event.owner;
    case "banished":
      return event.by;
    case "returnedToHand":
      return event.owner;
    case "exhausted":
    case "readied":
    case "stunned":
    case "countersChanged":
    case "becameEmpowered":
      return event.by;
    case "mightChanged":
    case "becameMighty":
      return after.cards[event.unit]?.controller ?? null;
    case "cardHidden":
      return event.seat;
    case "hiddenRemoved":
      return event.owner;
    case "showdownStarted":
      return event.focus;
    case "focusPassed":
      return event.from;
    case "combatStarted":
      return event.attacker;
    case "combatEnded":
      return event.result === "noResult" ? null : event.result.winner;
    case "damageDealt":
      return event.responsible;
    case "unitMoved":
      return event.by;
    case "controllerChanged":
      return event.to;
    default:
      return "seat" in event ? event.seat : null;
  }
}

/* ---------------------------------------------------------------- */
/*  Where an ability works (384–385)                                */
/* ---------------------------------------------------------------- */

/** On the board: a permanent at a Location, a legend, a battlefield (384.2). */
function onBoard(where: CardLocation | null): boolean {
  return (
    where?.zone === "base" ||
    where?.zone === "battlefield" ||
    where?.zone === "legendZone" ||
    where?.zone === "battlefieldCard"
  );
}

/**
 * 384–385: the ability works where its source is. On the board by default
 * (384.2); elsewhere only in the zone its text names, if that zone is public
 * (385: a hand is private, so a trigger there is not supported yet).
 */
function worksAt(where: CardLocation | null, ability: TriggeredAbility): boolean {
  const zone = ability.zone ?? "board";
  if (zone === "board") return onBoard(where);
  if (zone === "hand") return false;
  return where?.zone === zone;
}

/** Whether a card in the Main Deck is one a `looked` or `revealed` event saw (Nocturne). */
function lookedInDeck(event: GameEvent, id: CardInstanceId): boolean {
  return (event.kind === "looked" || event.kind === "revealed") && event.cards.includes(id);
}

function triggeredAbilities(def: CardDefinition | undefined): TriggeredAbility[] {
  return (def?.abilities ?? []).filter(
    (ability): ability is TriggeredAbility => ability.kind === "triggered",
  );
}

/**
 * 355.2: the Location of the play `event` names, read from its Pending/Chain Item
 * while the played card is still on the Chain (#368). Null for a spell or when
 * the item carries no Location.
 */
function playedLocation(state: GameState, event: GameEvent): Location | null {
  if (event.kind === "cardResolved") {
    const meta = playedMetaOf(event);
    if (meta !== undefined) return meta.location ?? null;
  }
  if (event.kind !== "cardResolved" && event.kind !== "cardPlayed") return null;
  const item = state.chain.items.find((candidate) => candidate.id === event.item);
  if (!item) return null;
  const location = (item.payload as { readonly location?: unknown }).location;
  if (typeof location !== "object" || location === null || !("kind" in location)) return null;
  const kind = (location as { kind?: unknown }).kind;
  if (kind === "base" || kind === "battlefield") return location as Location;
  return null;
}

/** The battlefield `event` names, or null. */
function battlefieldOf(event: GameEvent): CardInstanceId | null {
  return "battlefield" in event && typeof event.battlefield === "string"
    ? (event.battlefield as CardInstanceId)
    : null;
}

/** The Location of `id`, with a battlefield card located at its own battlefield. */
function locationOfSource(state: GameState, id: CardInstanceId): Location | null {
  const where = locateCard(state, id);
  if (where?.zone === "battlefieldCard") {
    return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
  }
  return locationOf(state, id);
}

/** "… here": the event's battlefield is the source's Location or the source itself. */
function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/** The battlefield of a `cardPlayed` event's chosen Location, if it was a battlefield. */
function playedBattlefield(state: GameState, event: GameEvent): CardInstanceId | null {
  const location = playedLocation(state, event);
  return location?.kind === "battlefield" ? location.id : null;
}

/** The battlefield `event` names (including the Location a `cardPlayed` was played to), or null. */
function eventBattlefieldOf(event: GameEvent, state: GameState): CardInstanceId | null {
  if (event.kind === "cardResolved" || event.kind === "cardPlayed") {
    return playedBattlefield(state, event);
  }
  return battlefieldOf(event);
}

function happenedHere(event: GameEvent, source: Source): boolean {
  const battlefield = eventBattlefieldOf(event, source.state);
  if (battlefield === null) return false;
  if (source.id === battlefield) return true;
  const where = locateCard(source.state, source.id);
  return (
    where?.zone === "battlefield" &&
    source.state.battlefields[where.battlefield]?.card === battlefield
  );
}

/**
 * Whether anything can trigger on events: a definition with a triggered
 * ability, or one that mentions Vision or Temporary anywhere (printed, or
 * granted by a passive or a step). Deathknell is queued by its death hook,
 * whatever this says.
 */
const TRIGGER_MARKERS: ReadonlySet<string> = new Set(
  [...TRIGGERED_KEYWORDS, "quickDraw", "weaponmaster"].filter((id) => id !== "deathknell"),
);

/** Whether a definition object mentions a triggering keyword as `id` or `keyword` (#368). */
function mentionsTriggerMarker(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => mentionsTriggerMarker(item, seen));
  for (const [key, child] of Object.entries(value)) {
    if (key === "kind" && child === "triggered") return true;
    if (
      (key === "id" || key === "keyword") &&
      typeof child === "string" &&
      TRIGGER_MARKERS.has(child)
    ) {
      return true;
    }
    if (typeof child === "object" && child !== null && mentionsTriggerMarker(child, seen)) {
      return true;
    }
  }
  return false;
}

/**
 * Dados imutáveis derivados da definição de carta para os scans de gatilho,
 * guardados na própria definição (sem registry de módulo). Definições montadas
 * à mão em testes calculam na hora.
 */
const TRIGGER_META = Symbol("rb.triggerMeta");

interface TriggerMeta {
  readonly exhausted: boolean;
  readonly triggered: boolean;
  readonly might: boolean;
}

function triggerMetaOf(def: CardDefinition): TriggerMeta | undefined {
  return (def as unknown as Record<symbol, TriggerMeta | undefined>)[TRIGGER_META];
}

function defWatchesExhausted(def: CardDefinition): boolean {
  return (
    def.abilities?.some(
      (ability) => ability.kind === "triggered" && ability.trigger.event === "exhausted",
    ) === true ||
    def.keywords?.some(
      (keyword) =>
        keyword.ability?.kind === "triggered" && keyword.ability.trigger.event === "exhausted",
    ) === true
  );
}

function defHasTriggeredAbilities(def: CardDefinition): boolean {
  // Printed keywords serialize as `{"id":"temporary"}`, a `grantKeyword` step as
  // `{"keyword":"temporary"}` (#368); both must count.
  return triggeredAbilities(def).length > 0 || mentionsTriggerMarker(def);
}

/** Guarda na definição, de forma não enumerável, os scans de gatilho derivados. */
export function cacheTriggerMeta<T extends CardDefinition>(def: T): T {
  if (TRIGGER_META in def) return def;
  Object.defineProperty(def, TRIGGER_META, {
    value: {
      exhausted: defWatchesExhausted(def),
      triggered: defHasTriggeredAbilities(def),
      might: mentionsMightChanges(def),
    } satisfies TriggerMeta,
  });
  return def;
}

/** Whether any definition has a trigger on the `exhausted` event. */
export function watchesExhausted(defs: CardDefinitionMap): boolean {
  for (const def of Object.values(defs)) {
    const meta = triggerMetaOf(def);
    if (meta !== undefined) {
      if (meta.exhausted) return true;
    } else if (defWatchesExhausted(def)) return true;
  }
  return false;
}

export function hasTriggeredAbilities(defs: CardDefinitionMap): boolean {
  for (const def of Object.values(defs)) {
    const meta = triggerMetaOf(def);
    if (meta !== undefined) {
      if (meta.triggered) return true;
    } else if (defHasTriggeredAbilities(def)) return true;
  }
  return false;
}

/** One object whose triggered abilities may trigger, with the state it is read on. */
interface Source {
  readonly id: CardInstanceId;
  readonly state: GameState;
  /** 420.4.a: this is the card whose play just completed its resolution. */
  readonly playedSelf?: true;
}

/**
 * Whether `id` may have a keyword that triggers on `event` (Vision on the
 * card played, Temporary on a permanent on the board), so its keywords are
 * worth reading.
 */
function keywordCandidate(
  event: GameEvent,
  state: GameState,
  id: CardInstanceId,
  locate: Locate,
): boolean {
  if (!KEYWORD_TRIGGER_EVENTS.has(event.kind)) return false;
  if (event.kind === "cardResolved" || event.kind === "cardPlayed") return id === event.card;
  return onBoard(locate(state, id));
}

/** `locateCard` of a state that is only read (see `locatorOf`). */
type Locate = (state: GameState, id: CardInstanceId) => CardLocation | null;

/** The objects with a triggered ability that may trigger on `event`. */
function sourcesFor(
  event: GameEvent,
  after: GameState,
  defs: CardDefinitionMap,
  locate: Locate,
  before?: GameState,
): Source[] {
  const withTriggers = (state: GameState, id: CardInstanceId) => {
    if (!Object.hasOwn(defs, state.cards[id]!.defId)) return false;
    const where = locate(state, id);
    return (
      onBoard(where) ||
      where?.zone === "trash" ||
      where?.zone === "banishment" ||
      where?.zone === "championZone" ||
      (where?.zone === "mainDeck" && lookedInDeck(event, id)) ||
      ((event.kind === "cardResolved" || event.kind === "cardPlayed") && event.card === id)
    );
  };
  const sources: Source[] = (Object.keys(after.cards) as CardInstanceId[])
    .filter((id) => withTriggers(after, id))
    .map((id) => ({ id, state: after }));
  if (before !== undefined && LEAVES_BOARD.has(event.kind)) {
    // 383.2.c.3: what left the board in the event sees it from the board.
    for (const id of Object.keys(before.cards) as CardInstanceId[]) {
      if (Object.hasOwn(after.cards, id) || !withTriggers(before, id)) continue;
      if (onBoard(locate(before, id))) sources.push({ id, state: before });
    }
  }
  return sources.map((source) =>
    (event.kind === "cardResolved" || event.kind === "cardPlayed") && source.id === event.card
      ? { ...source, playedSelf: true as const }
      : source,
  );
}

/* ---------------------------------------------------------------- */
/*  Matching (383.1–383.2)                                          */
/* ---------------------------------------------------------------- */

/** The state an object of the event is read on: after it, or before it when it left. */
function stateOfSubject(
  id: CardInstanceId,
  after: GameState,
  before?: GameState,
): GameState | null {
  if (Object.hasOwn(after.cards, id)) return after;
  if (before !== undefined && Object.hasOwn(before.cards, id)) return before;
  return null;
}

function designationOf(
  id: CardInstanceId,
  after: GameState,
  before?: GameState,
): string | undefined {
  const combat = after.showdown?.combat ?? before?.showdown?.combat ?? null;
  if (combat === null || !Object.hasOwn(combat.designations, id)) return undefined;
  return combat.designations[id];
}

/**
 * Whether a trigger on `named` triggers on an event of `kind`. A draw is a
 * draw (409): "when you draw" (`drew`) also triggers on the draws the turn
 * and the Scoring rules report as `cardsDrawn`.
 */
function namesEvent(trigger: TriggerCondition, kind: GameEvent["kind"]): boolean {
  const named = trigger.event;
  // 420.4.a: "when a card is played" is the act completed by its resolution.
  if (named === "cardPlayed") return kind === "cardResolved";
  if (named === kind || (named === "drew" && kind === "cardsDrawn")) return true;
  // 383.4.e–f: an Attack or Defend Trigger also sees the unit that gains the designation
  // after the Combat opened (`unitDesignated`), not only the ones there when it opens.
  return kind === "unitDesignated" && named === "combatStarted" && trigger.role !== undefined;
}

/** The Energy cost of the ability an `abilityActivated` event names. */
function activatedAbilityEnergyCost(
  event: Extract<GameEvent, { kind: "abilityActivated" }>,
  state: GameState,
  defs: CardDefinitionMap,
): number | null {
  if (typeof event.energyCost === "number") return event.energyCost;
  const item =
    event.item === null ? undefined : state.chain.items.find((entry) => entry.id === event.item);
  const payload = item?.payload as
    { readonly ability?: unknown; readonly baseCost?: { readonly energy?: number } } | undefined;
  if (typeof payload?.baseCost?.energy === "number") return payload.baseCost.energy;
  const carried = payload?.ability;
  if (
    typeof carried === "object" &&
    carried !== null &&
    "kind" in carried &&
    (carried as { kind: unknown }).kind === "activated" &&
    "cost" in carried
  ) {
    const cost = (carried as { cost: { readonly energy?: number } }).cost;
    return cost.energy ?? 0;
  }
  const def = Object.hasOwn(defs, event.defId) ? defs[event.defId] : undefined;
  const ability = def?.abilities?.find(
    (candidate) => candidate.id === event.abilityId && candidate.kind === "activated",
  );
  if (ability?.kind !== "activated") return null;
  return ability.cost.energy ?? 0;
}

/**
 * Whether `ability` of `source` triggers on `event` (383.1–383.2), and the
 * objects of the event it concerns (bound as "it" for its effect), or null.
 */
function triggersOn(
  ability: TriggeredAbility,
  source: Source,
  controller: Seat,
  event: GameEvent,
  after: GameState,
  evalCtx: EvalContext,
  before?: GameState,
  equatesScoreMethods: () => boolean = () => false,
): CardInstanceId[] | null {
  const { trigger } = ability;
  if (!namesEvent(trigger, event.kind)) return null;
  if (event.kind === "attached" && trigger.attachFilter !== undefined) {
    if (!matchesFilter(after, event.card, trigger.attachFilter, evalCtx, { anyZone: true })) {
      return null;
    }
  }
  if (event.kind === "unitKilled") {
    if (trigger.killer !== undefined) {
      const wanted = trigger.killer === "you" ? controller : opponentOf(controller);
      if (event.attributedBy !== wanted) return null;
    }
    if (trigger.attributedTo !== undefined && event.attributedSourceType !== trigger.attributedTo) {
      return null;
    }
  }
  // "When you recycle one or more cards to your Main Deck": Runes aren't cards.
  if (event.kind === "recycled" && event.count === event.runes) return null;
  if (trigger.player !== undefined) {
    const player = playerOf(event, after, before);
    const wanted = trigger.player === "you" ? controller : opponentOf(controller);
    if (player !== wanted) return null;
  }
  // 315.2.a.1, 317.1.a: the moment of the turn a phase or step start names.
  if (trigger.phase !== undefined) {
    if (event.kind !== "phaseStarted" && event.kind !== "stepStarted") return null;
    if (event.phase !== trigger.phase) return null;
  }
  if (trigger.step !== undefined) {
    if (event.kind !== "stepStarted" || event.step !== trigger.step) return null;
  }
  if (trigger.method !== undefined) {
    if (event.kind !== "scored") return null;
    // Skyfall of Areion: hold and conquer effects of the unit are one and the same.
    if (event.method !== trigger.method && !equatesScoreMethods()) return null;
  }
  if (trigger.counter !== undefined || trigger.counterChange !== undefined) {
    if (event.kind !== "countersChanged") return null;
    if (trigger.counter !== undefined && event.counter !== trigger.counter) return null;
    if (trigger.counterChange === "added" && !(event.added > 0)) return null;
    if (trigger.counterChange === "removed" && !(event.added < 0)) return null;
    if (trigger.counterChange === "spent" && !(event.added < 0 && event.spent)) return null;
  }
  if (trigger.mightAtLeast !== undefined) {
    if (event.kind !== "mightChanged") return null;
    if (!(event.from < trigger.mightAtLeast && event.to >= trigger.mightAtLeast)) return null;
  }
  if (trigger.mightDecreasedBy !== undefined) {
    if (event.kind !== "mightChanged") return null;
    if (!(event.from - event.to >= trigger.mightDecreasedBy)) return null;
  }
  if (trigger.combatResult !== undefined) {
    if (event.kind !== "combatEnded") return null;
    const result = event.result;
    const outcome =
      result === "noResult" ? "noResult" : result.winner === controller ? "win" : "lose";
    if (outcome !== trigger.combatResult) return null;
  }
  if (trigger.ability !== undefined) {
    if (event.kind !== "runeActivated" || event.ability !== trigger.ability) return null;
  }
  if (trigger.abilityCost !== undefined) {
    if (event.kind !== "abilityActivated") return null;
    const energy = activatedAbilityEnergyCost(event, after, evalCtx.defs);
    if (energy === null || !compare(energy, trigger.abilityCost)) return null;
  }
  if (trigger.here === true && !happenedHere(event, source)) return null;
  if (trigger.beforeBattlefieldStatus !== undefined) {
    const battlefield = battlefieldOf(event);
    if (battlefield === null) return null;
    const prior = before ?? source.state;
    const field = prior.battlefields.find((candidate) => candidate.card === battlefield);
    if (field === undefined) return null;
    const occupied = field.units.length > 0;
    const uncontrolled = field.controller === null;
    const status = {
      occupied,
      uncontrolled,
      open: !occupied && uncontrolled,
    }[trigger.beforeBattlefieldStatus];
    if (!status) return null;
  }
  if (trigger.fromHere === true) {
    if (event.kind !== "unitMoved") return null;
    const originState = before ?? source.state;
    const origin = Object.hasOwn(originState.cards, source.id)
      ? locationOfSource(originState, source.id)
      : null;
    if (origin === null || !sameLocation(origin, event.from)) return null;
  }
  if (trigger.from !== undefined) {
    if (event.kind !== "unitMoved" || event.from.kind !== trigger.from) return null;
  }
  if (trigger.sourceType !== undefined) {
    if (event.kind !== "targeted" || event.sourceType !== trigger.sourceType) return null;
  }
  if (trigger.playedTo !== undefined) {
    const location = playedLocation(after, event);
    if (
      (event.kind !== "cardResolved" && event.kind !== "cardPlayed") ||
      location?.kind !== trigger.playedTo
    ) {
      return null;
    }
  }
  if (trigger.destination !== undefined) {
    if (event.kind !== "unitMoved" || event.to.kind !== "battlefield") return null;
    if (!matchesFilter(after, event.to.id, trigger.destination, evalCtx, { anyZone: true })) {
      return null;
    }
  }
  const concerned = subjectsOf(event, after).filter((id) => {
    const state = stateOfSubject(id, after, before);
    if (state === null) return false;
    if (trigger.role !== undefined && designationOf(id, after, before) !== trigger.role) {
      return false;
    }
    return (
      trigger.filter === undefined ||
      matchesFilter(state, id, trigger.filter, evalCtx, { anyZone: true })
    );
  });
  if ((trigger.filter !== undefined || trigger.role !== undefined) && concerned.length === 0) {
    return null;
  }
  // 383.2.a.1, 383.2.c: the additional condition, read right after the event.
  if (
    trigger.condition !== undefined &&
    !evaluateCondition(source.state, trigger.condition, {
      ...evalCtx,
      bindings: { ...evalCtx.bindings, [TRIGGER_SUBJECT_BINDING]: concerned },
    })
  ) {
    return null;
  }
  // 124: a dead unit is a new object in the Trash; "it" reads that one (a
  // Deathknell's own `self` is already carried over to it, `executeKill`).
  if (event.kind === "unitKilled" && trigger.filter?.self !== true) {
    return concerned.map((id) => (id === event.unit ? event.trashId : id));
  }
  return concerned;
}

/**
 * How many extra times an ability of `controller` triggers on `event`
 * (383.3.e, 386): the sum of the `additionalTrigger` effects in play for it
 * (Blue Sentinel's "your hold effects for holding here trigger an additional
 * time"). `at: "here"` limits it to the event's battlefield being the
 * effect's source's Location.
 */
function additionalTriggerCount(
  state: GameState,
  effects: readonly ContinuousEffect[],
  locate: Locate,
  controller: Seat,
  event: GameEvent,
  named: CardInstanceId | null,
): number {
  let total = 0;
  for (const effect of effects) {
    if (effect.op.kind !== "additionalTrigger" || effect.target !== controller) continue;
    const op = effect.op;
    if (op.event !== event.kind) continue;
    if (op.keyword !== undefined) continue;
    if (op.method !== undefined && (event.kind !== "scored" || event.method !== op.method)) {
      continue;
    }
    if (op.at === "here") {
      if (named === null) continue;
      const where = locate(state, effect.sourceId);
      const at =
        where?.zone === "battlefield" || where?.zone === "battlefieldCard"
          ? state.battlefields[where.battlefield]?.card
          : undefined;
      if (at !== named) continue;
    }
    total += op.amount ?? 1;
  }
  return total;
}

/** Whether a step program names `eventPlayer` in one of its values. */
function readsEventPlayer(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(readsEventPlayer);
  if (typeof value !== "object" || value === null) return value === "eventPlayer";
  return Object.values(value).some(readsEventPlayer);
}

/** Whether an effect reads `playOrigin` in one of its conditions. */
function readsPlayOrigin(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(readsPlayOrigin);
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.kind === "playOrigin") return true;
  return Object.values(record).some(readsPlayOrigin);
}

/** The play-time frame pieces a Play Effect reads (`showedOff`, paid additional costs). */
interface PlayedFrameFacts {
  readonly bindings?: Readonly<Record<string, BoundValue>>;
  readonly paidAdditional?: readonly string[];
}

/** Whether a step program reads a `{ bound }` named `name`. */
function readsBinding(value: unknown, name: string): boolean {
  if (Array.isArray(value)) return value.some((child) => readsBinding(child, name));
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, child]) =>
    key === "bound" && typeof child === "string" ? child === name : readsBinding(child, name),
  );
}

/** A Play Effect: "when you play me" (383.4.a). */
function isPlayEffect(ability: TriggeredAbility): boolean {
  return ability.trigger.event === "cardPlayed" && ability.trigger.filter?.self === true;
}

/**
 * 832.1.c.1: the objects a [Show Off] picked as the card was played, for the
 * Play Effects of that card (they read them as `showedOff`).
 */
function playBindings(
  frame: PlayedFrameFacts | undefined,
  keywords: readonly KeywordInstance[],
): Pick<PendingTrigger, "bindings" | "paidAdditional"> | Record<string, never> {
  const defaults = Object.fromEntries(
    keywords
      .filter((keyword) => keyword.id === "showOff")
      .map((_, index) => [index === 0 ? SHOW_OFF_BINDING : `${SHOW_OFF_BINDING}${index + 1}`, []]),
  );
  const shown: Record<string, readonly CardInstanceId[]> = { ...defaults };
  for (const [name, value] of Object.entries(frame?.bindings ?? {})) {
    if (typeof value === "string") continue;
    if (name.startsWith(SHOW_OFF_BINDING) && typeof value === "number") continue;
    if (Array.isArray(value)) shown[name] = value;
  }
  const paid = frame?.paidAdditional;
  const hasPaid = Array.isArray(paid) && paid.length > 0;
  if (Object.keys(shown).length === 0 && !hasPaid) return {};
  return {
    ...(Object.keys(shown).length === 0
      ? {}
      : { bindings: Object.fromEntries(Object.entries(shown)) }),
    ...(hasPaid ? { paidAdditional: [...paid!] } : {}),
  };
}

/** The play-time frame facts of a Play Effect (from its `cardResolved` metadata). */
function playedFrameOf(
  event: GameEvent,
  source: Source,
  state: GameState,
): PlayedFrameFacts | undefined {
  if (source.playedSelf !== true) return undefined;
  const meta = event.kind === "cardResolved" ? playedMetaOf(event) : undefined;
  if (meta !== undefined)
    return { bindings: meta.frameBindings, paidAdditional: meta.paidAdditional };
  if (event.kind !== "cardResolved" && event.kind !== "cardPlayed") return undefined;
  return state.chain.items.find((item) => item.id === event.item)?.frame;
}

/** Within its limit (383.3.e, 386.3), counting what triggered earlier in this batch. */
function withinLimit(
  ability: TriggeredAbility,
  source: Source,
  controller: Seat,
  after: GameState,
  counted: Map<string, number>,
  limitSeat: Seat | undefined,
): boolean {
  const { limit } = ability;
  if (limit === undefined) return true;
  if (limit.per === "yourTurn" && after.turn.turnPlayer !== controller) return false;
  const key = abilityUseKey(source.id, ability.id, limitSeat);
  return (
    abilityUses(after, source.id, ability.id, limitSeat) + (counted.get(key) ?? 0) < limit.times
  );
}

/**
 * The triggered abilities that trigger on `events` (383.1–383.2), in event
 * order, then in the order of the sources in `state.cards`. `state` is the
 * state right after the events; `options.before`, the state right before,
 * lets objects that left the board see them (383.2.c.3). Pure: the caller
 * records the uses of limited abilities (`markAbilityUsed`).
 */
export function collectTriggers(
  after: GameState,
  events: readonly GameEvent[],
  defs: CardDefinitionMap,
  options: CollectOptions = {},
): TriggerMatch[] {
  const { before } = options;
  const rules = options.rules ?? { effectProviders: [] };
  const found: TriggerMatch[] = [];
  const counted = new Map<string, number>();
  /** "one or more": the index in `found` of a batch trigger already queued, and its subject count. */
  const batches = new Map<string, { index: number; count: number; atLeast?: number }>();
  // The continuous effects of a state are derived once per state, and the keywords of an object
  // once per state, not once per event and source: both are pure reads of a state that is not
  // changed during the collection.
  const mayHaveAdditionalTriggers =
    definitionsMayHavePassiveOp(defs, "additionalTrigger") ||
    after.effects.some((effect) => effect.op.kind === "additionalTrigger") ||
    after.delayed.length > 0;
  const memo = new Map<
    GameState,
    { effects?: ContinuousEffect[]; keywords: Map<CardInstanceId, readonly KeywordInstance[]> }
  >();
  // The Locations of a state, walked once per state (the state is not changed during the collection).
  const locators = new Map<GameState, ReturnType<typeof locatorOf>>();
  const locate: Locate = (state, id) => {
    let of = locators.get(state);
    if (of === undefined) locators.set(state, (of = locatorOf(state)));
    return of(id);
  };
  const effectsFor = (state: GameState): ContinuousEffect[] => {
    let ofState = memo.get(state);
    if (ofState === undefined) memo.set(state, (ofState = { keywords: new Map() }));
    return (ofState.effects ??= allEffects(state, defs, rules.effectProviders, TRIGGER_EFFECTS));
  };
  const keywordsFor = (state: GameState, id: CardInstanceId): readonly KeywordInstance[] => {
    let ofState = memo.get(state);
    if (ofState === undefined) memo.set(state, (ofState = { keywords: new Map() }));
    let keywords = ofState.keywords.get(id);
    if (keywords === undefined) {
      keywords = keywordsOf(state, defs, id, rules.effectProviders, effectsFor(state));
      ofState.keywords.set(id, keywords);
    }
    return keywords;
  };
  const needsOrdinal =
    Object.values(defs).some((def) =>
      def.abilities?.some(
        (ability) =>
          ability.kind === "triggered" &&
          (ability.trigger.first === true || ability.trigger.nth !== undefined),
      ),
    ) ||
    delayedTriggers(after, true).some(
      (delayed) =>
        delayed.ability.kind === "triggered" &&
        (delayed.ability.trigger.first === true || delayed.ability.trigger.nth !== undefined),
    );
  const runningCounters = needsOrdinal ? cloneTurnCounters((before ?? after).turnCounters) : null;
  for (const event of events) {
    if (UNTRIGGERABLE_EVENTS.has(event.kind)) continue;
    // The finalization event counts for 420.4.b but is not a trigger (420.4.a).
    if (event.kind === "cardPlayed") continue;
    const playMeta = event.kind === "cardResolved" ? playedMetaOf(event) : undefined;
    let previousCounters: ReturnType<typeof cloneTurnCounters> | null = null;
    if (runningCounters !== null) {
      previousCounters = cloneTurnCounters(runningCounters as unknown as TurnCounters);
      applyTurnEvent(runningCounters, event, {
        defs,
        state: after,
        ...(before === undefined ? {} : { before }),
      });
    }
    const ordinalMatches = (
      trigger: TriggerCondition,
      controller: Seat,
      already: boolean,
    ): boolean => {
      const nth = trigger.nth ?? (trigger.first === true ? 1 : undefined);
      if (nth === undefined || already) return true;
      if (event.kind === "cardResolved") {
        const playBefore = playMeta?.playCountsBefore;
        if (playBefore === undefined) return true;
        const playAfter = cardPlayCountsAfter(playBefore, defs[event.defId], playMeta!.token);
        const previous = cardPlayedCountForTrigger(playBefore, trigger);
        const current = cardPlayedCountForTrigger(playAfter, trigger);
        return previous < nth && current >= nth;
      }
      if (previousCounters === null || runningCounters === null) return true;
      const previous = countForTriggerOrdinal(
        previousCounters as unknown as TurnCounters,
        trigger,
        event,
        controller,
      );
      const current = countForTriggerOrdinal(
        runningCounters as unknown as TurnCounters,
        trigger,
        event,
        controller,
      );
      return previous < nth && current >= nth;
    };
    // A token can become a copy after it was played. Play Effects see the
    // definition it had at play time, including when matching other sources.
    const played = event.kind === "cardResolved" ? after.cards[event.card] : undefined;
    const state =
      event.kind === "cardResolved" && played?.token && played.defId !== event.defId
        ? { ...after, cards: { ...after.cards, [event.card]: { ...played, defId: event.defId } } }
        : after;
    const lookBack = lookBackOf(event, before);
    const named = eventBattlefieldOf(event, state);
    const eventBattlefield = named === null ? {} : { eventBattlefield: named };
    const movedLocations =
      event.kind === "unitMoved" ? { eventFrom: event.from, eventTo: event.to } : {};
    const facts = eventFacts(event, state);
    const actor = playerOf(event, after, lookBack);
    const playedCardFact: EvalContext["playedCard"] =
      event.kind === "cardResolved"
        ? {
            id: event.card,
            controller: event.seat,
            chosen: playMeta?.chosen ?? [],
            ...(playMeta?.paidCost === undefined ? {} : { paidCost: playMeta.paidCost }),
            ...((playMeta?.origin ?? event.origin) === undefined
              ? {}
              : { origin: playMeta?.origin ?? event.origin }),
          }
        : undefined;
    for (const source of sourcesFor(event, state, defs, locate, lookBack)) {
      if (options.onlySources !== undefined && !options.onlySources.has(source.id)) continue;
      const instance = source.state.cards[source.id]!;
      const where = locate(source.state, source.id);
      if (where?.zone === "facedown") continue;
      // 135.4: an attached Equipment's own Rules Text is Inactive, except the
      // "as this is attached" trigger of the attach event it just changed in.
      const attachedTrigger = event.kind === "attached" && event.card === source.id;
      if (isInactive(source.state, source.id) && !attachedTrigger) continue;
      const controller =
        where?.zone === "battlefieldCard"
          ? (source.state.battlefields[where.battlefield]!.controller ?? instance.controller)
          : instance.controller;
      const evalCtx: EvalContext = {
        defs,
        rules,
        source: source.id,
        controller,
        bindings: {},
        ...eventBattlefield,
        ...movedLocations,
        ...facts,
        ...(playedCardFact === undefined ? {} : { playedCard: playedCardFact }),
      };
      const playedFrame = playedFrameOf(event, source, state);
      const abilityEvalCtx: EvalContext =
        playedFrame === undefined
          ? evalCtx
          : {
              ...evalCtx,
              bindings: { ...evalCtx.bindings, ...(playedFrame.bindings ?? {}) },
              ...(playedFrame.paidAdditional === undefined
                ? {}
                : { paidAdditional: playedFrame.paidAdditional }),
            };
      // Vision and Temporary: the abilities of its keywords that name this event.
      const sourceKeywords = keywordsFor(source.state, source.id);
      const derived =
        keywordCandidate(event, source.state, source.id, locate) &&
        Object.hasOwn(defs, instance.defId)
          ? derivedAbilities(sourceKeywords).filter((ability) =>
              namesEvent(ability.trigger, event.kind),
            )
          : [];
      const printed = triggeredAbilities(defs[instance.defId]);
      const attached = attachedAbilities(source.state, defs, source.id).filter(
        (ability) => ability.kind === "triggered",
      );
      const equipment =
        // 420.4.a: um token jogado já está no board quando `cardPlayed` sai; ele
        // também qualifica para os Play Effects (#753).
        event.kind === "cardResolved" &&
        source.playedSelf === true &&
        (source.id === event.card || (instance.token === true && event.card === source.id))
          ? equipmentPlayEffects(sourceKeywords)
          : [];
      const dependent = Object.hasOwn(defs, instance.defId)
        ? dependentKeywordAbilities(sourceKeywords, defs[instance.defId]!.empowerLimit).filter(
            (ability) => ability.kind === "triggered",
          )
        : [];
      const granted = grantedAbilitiesFrom(effectsFor(source.state), source.id).filter(
        (ability): ability is TriggeredAbility => ability.kind === "triggered",
      );
      for (const ability of [
        ...printed,
        ...derived,
        ...dependent,
        ...attached,
        ...granted,
        ...equipment,
      ]) {
        const derivedKeyword = derived.includes(ability) ? derivedKeywordOf(ability.id) : null;
        if (
          derivedKeyword !== null &&
          isKeywordTriggerSuppressed(
            source.state,
            defs,
            controller,
            locationOfSource(source.state, source.id),
            derivedKeyword,
            rules.effectProviders,
          )
        ) {
          continue;
        }
        if (source.playedSelf === true) {
          if (!isPlayEffect(ability)) continue;
        } else if (!worksAt(where, ability)) {
          continue;
        }
        const limitSeat = ability.limit?.perPlayer === true ? (actor ?? controller) : undefined;
        const batchKey = ability.trigger.batch === true ? `${source.id}:${ability.id}` : null;
        const alreadyBatched = batchKey !== null && batches.has(batchKey);
        if (
          !alreadyBatched &&
          !withinLimit(ability, source, controller, state, counted, limitSeat)
        ) {
          continue;
        }
        const subjects = triggersOn(
          ability,
          source,
          controller,
          event,
          state,
          source.playedSelf === true ? abilityEvalCtx : evalCtx,
          lookBack,
          () =>
            effectsFor(state).some(
              (effect) => effect.op.kind === "equateScoreMethods" && effect.target === source.id,
            ),
        );
        if (subjects === null) continue;
        if (!ordinalMatches(ability.trigger, controller, alreadyBatched)) continue;
        if (alreadyBatched) {
          // "one or more": the same batch trigger already fired; add the subjects for "it".
          const batch = batches.get(batchKey!)!;
          if (subjects.length > 0) {
            batch.count += subjects.length;
            if (
              readsBinding(ability.effect, TRIGGER_SUBJECT_BINDING) ||
              batch.atLeast !== undefined
            ) {
              const previous = found[batch.index]!;
              const raw = previous.bindings?.[TRIGGER_SUBJECT_BINDING];
              const prior = Array.isArray(raw) ? (raw as readonly CardInstanceId[]) : [];
              (previous as { bindings?: Record<string, readonly CardInstanceId[]> }).bindings = {
                ...(previous.bindings as Record<string, readonly CardInstanceId[]> | undefined),
                [TRIGGER_SUBJECT_BINDING]: [...prior, ...subjects],
              };
            }
          }
          continue;
        }
        const extra =
          !mayHaveAdditionalTriggers || event.kind === "cardsDrawn" || event.kind === "cleanup"
            ? 0
            : additionalTriggerCount(state, effectsFor(state), locate, controller, event, named);
        const occurrences = 1 + extra;
        for (let occurrence = 0; occurrence < occurrences; occurrence += 1) {
          if (
            occurrence > 0 &&
            !withinLimit(ability, source, controller, state, counted, limitSeat)
          ) {
            break;
          }
          if (ability.limit !== undefined) {
            const key = abilityUseKey(source.id, ability.id, limitSeat);
            counted.set(key, (counted.get(key) ?? 0) + 1);
          }
          const play = playBindings(playedFrame, sourceKeywords);
          const bindings =
            subjects.length === 0 || !readsBinding(ability.effect, TRIGGER_SUBJECT_BINDING)
              ? play.bindings
              : { ...(play.bindings ?? {}), [TRIGGER_SUBJECT_BINDING]: subjects };
          if (batchKey !== null && occurrence === 0) {
            batches.set(batchKey, {
              index: found.length,
              count: subjects.length,
              ...(ability.trigger.batchAtLeast === undefined
                ? {}
                : { atLeast: ability.trigger.batchAtLeast }),
            });
          }
          // 124: a unit killed by the event is a new object in the Trash; its
          // trigger reads the card there ("banish me", "recycle me").
          const sourceId =
            event.kind === "unitKilled" &&
            source.id === event.unit &&
            ability.linkSource !== undefined
              ? event.trashId
              : source.id;
          found.push({
            controller,
            sourceId,
            defId: instance.defId,
            abilityId: ability.id,
            ...(ability.printedLine === undefined ? {} : { printedLine: ability.printedLine }),
            ...(printed.includes(ability) ? {} : { ability }),
            ...(bindings === undefined ? {} : { bindings }),
            ...(play.paidAdditional === undefined ? {} : { paidAdditional: play.paidAdditional }),
            ...(event.kind === "unitMoved" ? { eventFrom: event.from, eventTo: event.to } : {}),
            ...(named === null ? {} : { eventBattlefield: named }),
            ...(event.kind === "cardResolved" &&
            event.card === source.id &&
            event.origin === "facedown" &&
            named !== null
              ? { hiddenAt: named }
              : {}),
            ...((ability.actor === "eventPlayer" || readsEventPlayer(ability.effect)) &&
            actor !== null
              ? { eventPlayer: actor }
              : {}),
            ...(limitSeat === undefined ? {} : { limitSeat }),
            ...(event.kind === "cardResolved" &&
            event.origin !== undefined &&
            readsPlayOrigin(ability.effect)
              ? { eventOrigin: event.origin }
              : {}),
          });
        }
      }
    }
    // 391.2, 393: the Delayed Triggers, whether or not their source is still there.
    if (options.skipDelayed === true) continue;
    for (const delayed of delayedTriggers(state, true)) {
      if (delayed.once && counted.has(delayed.id)) continue;
      const evalCtx = {
        ...delayedEvalContext(delayed, defs, rules),
        ...facts,
        ...(playedCardFact === undefined ? {} : { playedCard: playedCardFact }),
      };
      const source: Source = { id: delayed.sourceId, state };
      const { ability } = delayed;
      const limitSeat = ability.limit?.perPlayer === true ? delayed.controller : undefined;
      if (!withinLimit(ability, source, delayed.controller, state, counted, limitSeat)) continue;
      const subjects = triggersOn(
        ability,
        source,
        delayed.controller,
        event,
        state,
        evalCtx,
        lookBack,
      );
      if (subjects === null) continue;
      if (!ordinalMatches(ability.trigger, delayed.controller, false)) continue;
      counted.set(delayed.id, 1);
      if (ability.limit !== undefined) {
        const key = abilityUseKey(delayed.sourceId, ability.id, limitSeat);
        counted.set(key, (counted.get(key) ?? 0) + 1);
      }
      const bindings =
        subjects.length === 0 || !readsBinding(ability.effect, TRIGGER_SUBJECT_BINDING)
          ? delayed.bindings
          : { ...delayed.bindings, [TRIGGER_SUBJECT_BINDING]: subjects };
      found.push({
        controller: delayed.controller,
        sourceId: delayed.sourceId,
        // A PendingTrigger names a definition; a Delayed Trigger may have none.
        defId: delayed.defId ?? "",
        abilityId: ability.id,
        ...(ability.limit === undefined ? {} : { ability }),
        ...(event.kind === "unitMoved" ? { eventFrom: event.from, eventTo: event.to } : {}),
        ...(named === null ? {} : { eventBattlefield: named }),
        ...((ability.actor === "eventPlayer" || readsEventPlayer(ability.effect)) && actor !== null
          ? { eventPlayer: actor }
          : {}),
        delayed: {
          id: delayed.id,
          defId: delayed.defId,
          step: ability.effect,
          ...(ability.optional ? { may: true as const } : {}),
          bindings,
        },
      });
    }
  }
  const dropped = new Set<number>();
  for (const batch of batches.values()) {
    if (batch.atLeast !== undefined && batch.count < batch.atLeast) dropped.add(batch.index);
  }
  return dropped.size === 0 ? found : found.filter((_, index) => !dropped.has(index));
}

/** Queue collected triggers in `GameState.pendingTriggers`, recording limited uses (386.3). */
function enqueueMatches(
  draft: Draft<GameState>,
  found: readonly TriggerMatch[],
  ctx: Pick<ChainContext, "defs" | "rules">,
): void {
  for (const match of found) {
    const { limitSeat, ...trigger } = match;
    const id = `tr${draft.nextInstance}`;
    draft.nextInstance += 1;
    draft.pendingTriggers.push(
      JSON.parse(JSON.stringify({ id, ...trigger })) as Draft<PendingTrigger>,
    );
    if (trigger.delayed !== undefined) {
      if (trigger.ability?.limit !== undefined) {
        markAbilityUsed(draft, trigger.sourceId, trigger.abilityId, limitSeat);
      }
      // A "next time" Delayed Trigger ends as it triggers.
      const instance = draft.delayed.find((candidate) => candidate.id === trigger.delayed!.id);
      if (instance?.once) removeDelayed(draft, instance.id);
      continue;
    }
    const ability = trigger.ability ?? abilityOf(ctx.defs, trigger.defId, trigger.abilityId);
    if (ability.limit !== undefined) {
      markAbilityUsed(draft, trigger.sourceId, trigger.abilityId, limitSeat);
    }
  }
}

/** Whether any definition can trigger on a Might change ("When my Might becomes N"). */
function mentionsMightChanges(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(mentionsMightChanges);
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (
    record.event === "mightChanged" ||
    record.event === "becameMighty" ||
    "mightAtLeast" in record ||
    "mightDecreasedBy" in record
  ) {
    return true;
  }
  return Object.values(record).some(mentionsMightChanges);
}

function watchesMightChanges(defs: CardDefinitionMap): boolean {
  for (const def of Object.values(defs)) {
    const meta = triggerMetaOf(def);
    if (meta !== undefined) {
      if (meta.might) return true;
    } else if (mentionsMightChanges(def)) return true;
  }
  return false;
}

/**
 * Synthetic `mightChanged` events for units on the board in both `before` and
 * `after` whose Effective Might changed. New units did not "become" a Might:
 * they do not trigger threshold abilities on entering (conservative reading).
 */
function mightChangedEvents(
  before: GameState,
  after: GameState,
  defs: CardDefinitionMap,
  providers: EngineRules["effectProviders"],
): GameEvent[] {
  const events: GameEvent[] = [];
  // Os efeitos de cada estado são derivados uma vez, não uma vez por unidade (#599).
  const effectsBefore = allEffects(before, defs, providers, MIGHT_EFFECTS);
  const effectsAfter = allEffects(after, defs, providers, MIGHT_EFFECTS);
  const isUnitLocation = (where: CardLocation | null): boolean =>
    where?.zone === "base" || where?.zone === "battlefield";
  for (const id of (Object.keys(after.cards) as CardInstanceId[]).sort()) {
    const instance = after.cards[id]!;
    const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
    if (def === undefined || !Object.hasOwn(before.cards, id)) continue;
    const beforeDefId = before.cards[id]!.defId;
    const beforeDef = Object.hasOwn(defs, beforeDefId) ? defs[beforeDefId] : undefined;
    if (
      !isUnitLike(before, beforeDef, id) ||
      !isUnitLike(after, def, id) ||
      !isUnitLocation(locateCard(before, id)) ||
      !isUnitLocation(locateCard(after, id))
    ) {
      continue;
    }
    const from = getMight(before, defs, id, providers, effectsBefore);
    const to = getMight(after, defs, id, providers, effectsAfter);
    if (from !== to) {
      events.push({ kind: "mightChanged", unit: id, from, to });
      if (from < MIGHTY_THRESHOLD && to >= MIGHTY_THRESHOLD) {
        events.push({ kind: "becameMighty", unit: id, from, to });
      }
    }
  }
  return events;
}

/**
 * Queue what triggers on `events` in `GameState.pendingTriggers` and record
 * the uses of limited abilities (386.3). Returns how many triggered.
 */
export function queueTriggers(
  draft: Draft<GameState>,
  events: readonly GameEvent[],
  before: GameState | undefined,
  ctx: Pick<ChainContext, "defs" | "rules">,
): number {
  if (draft.status.kind !== "playing") {
    settleFreshDelayed(draft);
    return 0;
  }

  // The collection only reads the state: a plain snapshot spares a proxy trap per field (#126).
  const state = readable(draft) as GameState;
  const mightEvents =
    before !== undefined && watchesMightChanges(ctx.defs)
      ? mightChangedEvents(before, state, ctx.defs, ctx.rules.effectProviders)
      : [];
  const allEvents =
    mightEvents.length === 0
      ? events
      : events.length === 0
        ? mightEvents
        : [...events, ...mightEvents];
  if (allEvents.length === 0) {
    settleFreshDelayed(draft);
    return 0;
  }
  const found = collectTriggers(state, allEvents, ctx.defs, {
    ...(before === undefined ? {} : { before }),
    rules: ctx.rules,
  });
  enqueueMatches(draft, found, ctx);
  // What was created during these events sees the next ones (359.3.f.3.a).
  settleFreshDelayed(draft);
  return found.length;
}

/**
 * 383.4.g: activate the Conquer Effects of `unitIds` without a Score. Each
 * unit's own Conquer triggered abilities trigger, controlled by that unit's
 * controller, as if it had conquered the battlefield it is at (Hunt included).
 */
export function queueConquerEffects(
  draft: Draft<GameState>,
  unitIds: readonly CardInstanceId[],
  ctx: Pick<ChainContext, "defs" | "rules">,
): number {
  if (unitIds.length === 0 || draft.status.kind !== "playing") return 0;
  const state = readable(draft) as GameState;
  const found: TriggerMatch[] = [];
  for (const unit of unitIds) {
    const where = locateCard(state, unit);
    if (where?.zone !== "battlefield") continue;
    const instance = state.cards[unit];
    if (!instance || !Object.hasOwn(ctx.defs, instance.defId)) continue;
    const event: GameEvent = {
      kind: "scored",
      seat: instance.controller,
      battlefield: state.battlefields[where.battlefield]!.card,
      method: "conquer",
    };
    found.push(
      ...collectTriggers(state, [event], ctx.defs, {
        rules: ctx.rules,
        onlySources: new Set([unit]),
        skipDelayed: true,
      }),
    );
  }
  enqueueMatches(draft, found, ctx);
  return found.length;
}

/* ---------------------------------------------------------------- */
/*  Onto the chain (383.3)                                          */
/* ---------------------------------------------------------------- */

function abilityOf(defs: CardDefinitionMap, defId: string, abilityId: string): TriggeredAbility {
  const def = Object.hasOwn(defs, defId) ? defs[defId] : undefined;
  const ability = triggeredAbilities(def).find((candidate) => candidate.id === abilityId);
  if (!ability) throw new InternalEngineError(`No triggered ability ${abilityId} on ${defId}`);
  return ability;
}

/** The triggered ability of a trigger item: the one it carries (a keyword's), or its definition's. */
function abilityOfItem(defs: CardDefinitionMap, item: ChainItem): TriggeredAbility {
  const payload = item.payload as unknown as TriggerPayload;
  return payload.ability ?? abilityOf(defs, payload.defId, item.abilityId ?? "");
}

/**
 * A card being played or an ability being activated is still Pending: what
 * triggered waits until it is Finalized (383.4.a), so that every trigger of
 * the same event (its Play Effects included) goes on the chain together, in
 * the order of 383.3.d–383.3.d.1, with the permanent already on the board.
 */
function playStillPending(state: GameState): boolean {
  return state.chain.items.some((item) => item.status === "pending" && item.origin === undefined);
}

/**
 * The card of `item` was Finalized (and, for a permanent, entered the
 * board): its Play Effects can now go on the chain. `moveCard` updates their source.
 */
export function releasePlayEffects(draft: Draft<GameState>, item: ChainItem): void {
  if (item.kind !== "card") return;
  for (const trigger of draft.pendingTriggers) {
    if (trigger.afterItem !== item.id) continue;
    delete trigger.afterItem;
  }
}

/** Throws on a rejection: a trigger is never an intent to reject. */
const throwingReject: FinalizationEnv["reject"] = (code, message) => {
  throw new IllegalIntentError(code, message, null);
};

/**
 * Put one pending trigger on the chain as a Pending item (383.3) and make its
 * choices (355, 402: the pipeline's `chooseHooks`). One that cannot make
 * them (no legal target) is removed from the chain.
 */
function putTriggerOnChain(
  draft: Draft<GameState>,
  trigger: PendingTrigger,
  ctx: ChainContext,
): void {
  const index = draft.pendingTriggers.findIndex((candidate) => candidate.id === trigger.id);
  if (index < 0) throw new InternalEngineError(`No pending trigger ${trigger.id}`);
  draft.pendingTriggers.splice(index, 1);
  if (trigger.reflexive !== undefined) {
    // 389.1: a Reflexive Trigger carries its own steps.
    const reflexive = trigger.reflexive;
    pushCarriedTrigger(draft, {
      controller: trigger.controller,
      source: trigger.sourceId,
      defId: trigger.defId === "" ? null : trigger.defId,
      step: reflexive.step,
      may: reflexive.may === true,
      bindings: reflexive.bindings,
      ...(reflexive.sourceType === undefined ? {} : { sourceType: reflexive.sourceType }),
      ...(reflexive.eventBattlefield === undefined
        ? {}
        : { eventBattlefield: reflexive.eventBattlefield }),
    });
    return;
  }
  if (trigger.delayed !== undefined) {
    // 391.2: it carries its steps; finalized like a Reflexive Trigger's item.
    pushCarriedTrigger(draft, {
      controller: trigger.controller,
      source: trigger.sourceId,
      defId: trigger.delayed.defId,
      step: trigger.delayed.step,
      may: trigger.delayed.may === true,
      bindings: trigger.delayed.bindings,
    });
    return;
  }
  const triggerAbility = trigger.ability ?? abilityOf(ctx.defs, trigger.defId, trigger.abilityId);
  const actor = triggerAbility.actor === "eventPlayer" ? trigger.eventPlayer : undefined;
  // "The third time you've played this ability this turn": the ordinal goes
  // into the frame (`ABILITY_PLAYS_BINDING`, read with `boundIs`), so two plays of it
  // in one batch each keep their own number.
  const playKey = `${trigger.controller}:${trigger.defId}:${trigger.abilityId}`;
  const abilityPlays = (draft.turnCounters.abilityPlayed[playKey] ?? 0) + 1;
  (draft.turnCounters.abilityPlayed as Record<string, number>)[playKey] = abilityPlays;
  const frame: ExecutorFrame = {
    source: trigger.sourceId,
    sourceType: "ability",
    controller: trigger.controller,
    ...(actor === undefined ? {} : { actor }),
    bindings: { ...trigger.bindings, [ABILITY_PLAYS_BINDING]: abilityPlays },
    targets: {},
    modes: [],
    ...(trigger.paidAdditional === undefined
      ? {}
      : { paidAdditional: [...trigger.paidAdditional] }),
    ...(trigger.eventOrigin === undefined ? {} : { eventOrigin: trigger.eventOrigin }),
    ...(trigger.sourceLocation === undefined ? {} : { sourceLocation: trigger.sourceLocation }),
    ...(trigger.eventFrom === undefined ? {} : { eventFrom: trigger.eventFrom }),
    ...(trigger.eventTo === undefined ? {} : { eventTo: trigger.eventTo }),
    ...(trigger.eventPlayer === undefined ? {} : { eventPlayer: trigger.eventPlayer }),
    ...(trigger.eventBattlefield === undefined
      ? {}
      : { eventBattlefield: trigger.eventBattlefield }),
    ...(trigger.ability?.linkSource === undefined
      ? {}
      : { linkSource: trigger.ability.linkSource }),
    ...(trigger.hiddenAt === undefined ? {} : { hiddenAt: trigger.hiddenAt }),
  };
  const id = pushPending(draft, {
    kind: "ability",
    controller: trigger.controller,
    sourceId: trigger.sourceId,
    payload: {
      type: PLAY_ABILITY,
      defId: trigger.defId,
      ...(trigger.ability === undefined ? {} : { ability: trigger.ability }),
    },
    origin: "triggered",
    abilityId: trigger.abilityId,
    frame,
  });
  const env: FinalizationEnv = { defs: ctx.defs, reject: throwingReject };
  try {
    for (const hook of ctx.rules.finalization.chooseHooks) {
      const item = draft.chain.items.find((candidate) => candidate.id === id)!;
      hook(draft, item, env);
    }
  } catch (error) {
    if (!isIllegalIntentError(error)) throw error;
    removeFromChain(draft, id, ctx);
  }
}

/** Identical Reflexive Triggers created together go on the Chain in order (389.2). */
function sameReflexive(triggers: readonly PendingTrigger[]): boolean {
  const first = triggers[0];
  if (first?.reflexive === undefined) return false;
  const key = canonicalJson(first.reflexive);
  return triggers.every(
    (trigger) =>
      trigger.sourceId === first.sourceId &&
      trigger.abilityId === "reflexive" &&
      trigger.reflexive !== undefined &&
      canonicalJson(trigger.reflexive) === key,
  );
}

/**
 * 383.3.d–383.3.d.1: put the pending triggers on the chain, the Turn
 * Player's first. A player with one puts it on at once; one with two or more
 * is asked to order them (`orderItems`), and the rest waits for the answer.
 * Returns whether anything happened.
 */
export function flushTriggers(draft: Draft<GameState>, ctx: ChainContext): boolean {
  if (draft.pendingTriggers.length === 0 || playStillPending(draft as GameState)) return false;
  const ready = draft.pendingTriggers;
  const turnPlayer = draft.turn.turnPlayer;
  for (const seat of [turnPlayer, opponentOf(turnPlayer)]) {
    const mine = ready.filter((trigger) => trigger.controller === seat) as PendingTrigger[];
    if (mine.length === 0) continue;
    if (mine.length === 1 || sameReflexive(mine)) {
      putTriggerOnChain(draft, mine[0]!, ctx);
      return true;
    }
    const ids = mine.map((trigger) => trigger.id);
    askDecision(
      draft,
      seat,
      { kind: "orderItems", items: ids },
      TRIGGER_ORDER_CONTINUATION,
      { seat },
      ctx,
    );
    return true;
  }
  return false;
}

/** 383.3.d: the answer is the order to put them on the chain; the last resolves first. */
function resumeOrder(
  draft: Draft<GameState>,
  answer: DecisionValue,
  _frame: DecisionValue,
  ctx: ResumeContext,
): void {
  if (!Array.isArray(answer)) throw new InternalEngineError("orderItems answers a list");
  for (const id of answer) {
    const trigger = draft.pendingTriggers.find((candidate) => candidate.id === id);
    if (!trigger) throw new InternalEngineError(`No pending trigger ${String(id)}`);
    putTriggerOnChain(draft, { ...trigger } as PendingTrigger, ctx);
  }
}

/* ---------------------------------------------------------------- */
/*  Finalizing: "you may" and the cost (383.3.a–b, 403–405)         */
/* ---------------------------------------------------------------- */

/** What a trigger item's payload keeps once its "may" and cost were settled. */
interface TriggerPayload {
  readonly type: typeof PLAY_ABILITY;
  readonly defId: string;
  /** The ability, when the definition does not hold it (a keyword's). */
  readonly ability?: TriggeredAbility;
  readonly decided?: true;
}

function splitCost(cost: CostExpr): { pool: Cost; rest: CostExpr } {
  const { energy, power, ...rest } = cost;
  return { pool: { energy: energy ?? 0, power: [...(power ?? [])] }, rest };
}

function stepEnvFor(item: ChainItem, ctx: ChainContext | ResumeContext): StepEnv {
  const base = item.frame ?? {
    source: item.sourceId ?? null,
    controller: item.controller,
    bindings: {},
    targets: {},
    modes: [],
  };
  const controller = base.actor ?? base.controller;
  const frame: ExecutorFrame = { ...base, controller };
  return {
    frame,
    evalCtx: {
      defs: ctx.defs,
      rules: ctx.rules,
      source: frame.source,
      controller,
      bindings: frame.bindings,
      ...(frame.sourceLocation === undefined ? {} : { sourceLocation: frame.sourceLocation }),
      ...(frame.eventPlayer === undefined ? {} : { eventPlayer: frame.eventPlayer }),
      ...(frame.eventBattlefield === undefined ? {} : { eventBattlefield: frame.eventBattlefield }),
      ...(frame.eventFrom === undefined ? {} : { eventFrom: frame.eventFrom }),
      ...(frame.eventTo === undefined ? {} : { eventTo: frame.eventTo }),
      ...(frame.eventOrigin === undefined ? {} : { eventOrigin: frame.eventOrigin }),
    },
    ctx: { defs: ctx.defs, events: ctx.events, rules: ctx.rules },
  };
}

/** The cards in the payer's hand a trigger's "discard" cost may discard. */
function discardOptions(
  state: GameState,
  discard: NonNullable<CostExpr["discard"]>,
  payer: Seat,
  evalCtx: EvalContext,
): CardInstanceId[] {
  const hand = state.players[payer].hand;
  return discard.filter === undefined
    ? [...hand]
    : objectsMatching(
        state,
        { ...discard.filter, zone: "hand" },
        { ...evalCtx, controller: payer },
      ).filter((id) => hand.includes(id));
}

/**
 * Whether the controller can pay `cost` now: the Rune Pool part from their
 * pool plus the runes they may activate while paying (430.3, the canonical
 * payment), the rest through the cost payer.
 */
function canPay(
  state: GameState,
  item: ChainItem,
  cost: CostExpr,
  ctx: ChainContext,
  domains: CardDefinition["domains"],
  payer: Seat,
  sourceType: CardDefinition["type"],
): boolean {
  const { pool, rest } = splitCost(cost);
  const context = spendContext(state, { kind: "triggeredAbility", sourceType });
  if (canonicalPayment(state, payer, pool, ctx.defs, domains, context) === null) return false;
  const { discard, ...others } = rest;
  if (discard !== undefined) {
    const options = discardOptions(state, discard, payer, stepEnvFor(item, ctx).evalCtx);
    if (options.length < discard.count) return false;
  }
  return (
    isFreeCost(others) || ctx.rules.costPayer.canPay(state, others, payer, stepEnvFor(item, ctx))
  );
}

/**
 * Before a Pending trigger item is finalized: its "you may" and its cost at
 * its start (383.3.a–b) are one `yesNo`, "yes" viable only when the cost can
 * be paid. Returns whether the item is ready to finalize, or waits for the
 * answer.
 */
export function prepareTrigger(
  draft: Draft<GameState>,
  item: ChainItem,
  ctx: ChainContext,
): "ready" | "waiting" {
  if (item.origin !== "triggered") return "ready";
  const payload = item.payload as unknown as TriggerPayload;
  if (payload.decided) return "ready";
  const ability = abilityOfItem(ctx.defs, item);
  const cost = ability.cost ?? {};
  if (!ability.optional && isFreeCost(cost)) return "ready";
  const def = ctx.defs[payload.defId]!;
  const actor = item.frame?.actor ?? item.controller;
  const yesViable = canPay(draft as GameState, item, cost, ctx, def.domains, actor, def.type);
  const { pool } = splitCost(cost);
  const pays =
    pool.energy > 0 || pool.power.length > 0
      ? {
          cost: pool,
          domains: def.domains,
          use: { kind: "triggeredAbility" as const, sourceType: def.type },
        }
      : {};
  askDecision(
    draft,
    actor,
    {
      kind: "yesNo",
      yesViable,
      chainItem: item.id,
      ...(pays.cost === undefined ? {} : { pays }),
    },
    TRIGGER_COST_CONTINUATION,
    { item: item.id },
    ctx,
  );
  return "waiting";
}

/**
 * Asks for the card(s) a trigger's "discard" cost discards, or records them
 * directly when there is no choice. Returns true when it asked a decision.
 */
function chooseTriggerDiscard(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  ability: TriggeredAbility,
  ctx: ResumeContext,
): boolean {
  const { rest } = splitCost(ability.cost ?? {});
  if (rest.discard === undefined) return false;
  const count = rest.discard.count;
  const actor = item.frame?.actor ?? item.controller;
  const options = discardOptions(
    draft as GameState,
    rest.discard,
    actor,
    stepEnvFor(item as ChainItem, ctx).evalCtx,
  );
  if (options.length < count) {
    throw new InternalEngineError("A trigger cost discards with too few cards in hand");
  }
  if (options.length > count) {
    askDecision(
      draft,
      actor,
      { kind: "chooseObjects", options, min: count, max: count, action: "discard" },
      TRIGGER_COST_DISCARD_CONTINUATION,
      { item: item.id },
      ctx,
    );
    return true;
  }
  if (item.frame === undefined) {
    throw new InternalEngineError("A trigger cost choice needs the item's frame");
  }
  item.frame.bindings = {
    ...item.frame.bindings,
    [TRIGGER_COST_DISCARD_BINDING]: options.slice(0, count),
  };
  return false;
}

/** Pays the trigger's cost once any buffed object it spends is known. */
function payTriggerCost(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  payload: TriggerPayload,
  ability: TriggeredAbility,
  ctx: ResumeContext,
): void {
  const { pool, rest } = splitCost(ability.cost ?? {});
  const def = ctx.defs[payload.defId]!;
  const actor = item.frame?.actor ?? item.controller;
  const paid = payCost(draft.runePools[actor], pool, def.domains, {
    context: spendContext(draft as GameState, {
      kind: "triggeredAbility",
      sourceType: def.type,
    }),
  });
  if (isIllegalIntentError(paid)) {
    throw new IllegalIntentError(
      "cannot_pay_cost",
      `Not enough resources to pay the cost of this ability: ${paid.message}`,
      null,
    );
  }
  draft.runePools[actor] = paid;
  recordSpent(draft, actor, { energy: pool.energy, power: pool.power.length });
  const { discard, ...others } = rest;
  if (discard !== undefined) {
    const bound = item.frame?.bindings[TRIGGER_COST_DISCARD_BINDING];
    const chosen = Array.isArray(bound) ? bound : [];
    if (chosen.length < discard.count) {
      throw new InternalEngineError("A trigger cost discards without its chosen cards");
    }
    const zone = trashZoneFor(draft as GameState, ctx.defs, ctx.rules.effectProviders, actor);
    const cards = chosen.slice(0, discard.count).map((id) => {
      if (!draft.players[actor].hand.includes(id)) {
        throw new InternalEngineError(`Cost discard ${id} is not in ${actor}'s hand`);
      }
      return moveCard(draft, id, { zone, seat: actor });
    });
    ctx.events.push({ kind: "discarded", seat: actor, cards, random: false });
  }
  if (!isFreeCost(others)) {
    ctx.rules.costPayer.pay(draft, others, actor, stepEnvFor(item as ChainItem, ctx));
  }
  item.payload = { ...payload, decided: true };
}

/**
 * "Yes": pay the cost and let it finalize; "no": remove it (405.2, not a
 * Counter). The runes of `decide`'s `payWith` were activated just before
 * (430.3); a "yes" whose pool still cannot pay is rejected (383.3.b.1). A
 * `spendBuff` cost with more matching units than it spends asks which first.
 */
function resumeCost(
  draft: Draft<GameState>,
  answer: DecisionValue,
  frame: DecisionValue,
  ctx: ResumeContext,
): void {
  const itemId = (frame as { item?: unknown }).item;
  const item = draft.chain.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new InternalEngineError(`No trigger item ${String(itemId)} on the chain`);
  if (answer !== true) {
    removeFromChain(draft, item.id, ctx);
    return;
  }
  const payload = item.payload as unknown as TriggerPayload;
  const ability = abilityOfItem(ctx.defs, item as ChainItem);
  const { rest } = splitCost(ability.cost ?? {});
  if (rest.spendBuff !== undefined) {
    const raw = rest.spendBuff.count ?? 1;
    const actor = item.frame?.actor ?? item.controller;
    const options = spendBuffChoices(
      draft as GameState,
      rest,
      actor,
      stepEnvFor(item as ChainItem, ctx).evalCtx,
    );
    const count = raw === "anyNumber" ? options.length : raw;
    if (raw !== "anyNumber" && options.length > count) {
      askDecision(
        draft,
        actor,
        { kind: "chooseObjects", options, min: count, max: count, action: "spendBuff" },
        TRIGGER_COST_BUFF_CONTINUATION,
        { item: item.id },
        ctx,
      );
      return;
    }
    if (raw !== "anyNumber" && options.length === 0) {
      throw new InternalEngineError("A trigger cost spends a buff with none to spend");
    }
    if (item.frame === undefined) {
      throw new InternalEngineError("A trigger cost choice needs the item's frame");
    }
    item.frame.bindings = {
      ...item.frame.bindings,
      [COST_SPEND_BUFF_BINDING]: options.slice(0, count),
    };
  }
  if (chooseTriggerDiscard(draft, item, ability, ctx)) return;
  payTriggerCost(draft, item, payload, ability, ctx);
}

/** Records the buffed object(s) a trigger's cost spends, then pays it. */
function resumeCostBuff(
  draft: Draft<GameState>,
  answer: DecisionValue,
  frame: DecisionValue,
  ctx: ResumeContext,
): void {
  const itemId = (frame as { item?: unknown }).item;
  const item = draft.chain.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new InternalEngineError(`No trigger item ${String(itemId)} on the chain`);
  const payload = item.payload as unknown as TriggerPayload;
  const ability = abilityOfItem(ctx.defs, item as ChainItem);
  if (item.frame === undefined) {
    throw new InternalEngineError("A trigger cost choice needs the item's frame");
  }
  item.frame.bindings = {
    ...item.frame.bindings,
    [COST_SPEND_BUFF_BINDING]: answer as CardInstanceId[],
  };
  if (chooseTriggerDiscard(draft, item, ability, ctx)) return;
  payTriggerCost(draft, item, payload, ability, ctx);
}

/** Records the card(s) a trigger's cost discards, then pays it. */
function resumeCostDiscard(
  draft: Draft<GameState>,
  answer: DecisionValue,
  frame: DecisionValue,
  ctx: ResumeContext,
): void {
  const itemId = (frame as { item?: unknown }).item;
  const item = draft.chain.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new InternalEngineError(`No trigger item ${String(itemId)} on the chain`);
  const payload = item.payload as unknown as TriggerPayload;
  const ability = abilityOfItem(ctx.defs, item as ChainItem);
  if (item.frame === undefined) {
    throw new InternalEngineError("A trigger cost choice needs the item's frame");
  }
  item.frame.bindings = {
    ...item.frame.bindings,
    [TRIGGER_COST_DISCARD_BINDING]: answer as CardInstanceId[],
  };
  payTriggerCost(draft, item, payload, ability, ctx);
}

/** The built-in decision continuations of triggers. */
export const TRIGGER_CONTINUATIONS = Object.freeze({
  [TRIGGER_ORDER_CONTINUATION]: resumeOrder,
  [TRIGGER_COST_CONTINUATION]: resumeCost,
  [TRIGGER_COST_BUFF_CONTINUATION]: resumeCostBuff,
  [TRIGGER_COST_DISCARD_CONTINUATION]: resumeCostDiscard,
});
