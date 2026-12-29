/**
 * Turn history counters (E12): what each seat did or what happened to its
 * objects this turn. Emptied when any turn starts (`turn.ts`), Additional
 * Turns included. Counters are derived only from the game's own events and
 * from costs actually paid, so replay and trusted intents produce the same
 * state.
 */

import type { Draft } from "immer";
import type { TriggerCondition } from "./dsl/trigger";
import type { TurnCounterEvent } from "./dsl/condition";
import {
  isPrintedUnitGear,
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
  type Seat,
  type TargetedChoiceRecord,
  type TurnCardPlayCounts,
  type TurnCounters,
} from "./types";

interface MutableTurnCounters {
  cardPlayed: Record<Seat, { -readonly [K in keyof TurnCardPlayCounts]: TurnCardPlayCounts[K] }>;
  targeted: Record<Seat, TargetedChoiceRecord[]>;
  energySpent: Record<Seat, number>;
  powerSpent: Record<Seat, number>;
  energySpentOnSpells: Record<Seat, number>;
  powerSpentOnSpells: Record<Seat, number>;
  discarded: Record<Seat, number>;
  recycled: Record<Seat, number>;
  banished: Record<Seat, number>;
  xpGained: Record<Seat, number>;
  moved: Record<Seat, number>;
  combatStarted: Record<Seat, number>;
  combatEnded: Record<Seat, number>;
  unitDied: Record<Seat, number>;
  gearDied: Record<Seat, number>;
  tokenDied: Record<Seat, number>;
  hidden: Record<Seat, number>;
  drawn: Record<Seat, number>;
  heldPoints: Record<Seat, number>;
  damageDealtBySource: Record<string, number>;
  damageReceivedByUnit: Record<string, number>;
  events: Record<string, Record<Seat, number>>;
  abilityPlayed: Record<string, number>;
}

const zeroCardPlays = (): TurnCardPlayCounts => ({
  total: 0,
  unit: 0,
  gear: 0,
  spell: 0,
  token: 0,
  tokenUnit: 0,
  tokenGear: 0,
  nonTokenUnit: 0,
  nonTokenGear: 0,
});

/**
 * The card-play counts after one play of `def` (token or not): the same
 * increments `applyTurnEvent` does for a `cardPlayed` event (420.4.b).
 */
export function cardPlayCountsAfter(
  before: TurnCardPlayCounts,
  definition: CardDefinition | undefined,
  token: boolean,
): TurnCardPlayCounts {
  const played = { ...before };
  const type = definition?.type;
  played.total += 1;
  if (token) played.token += 1;
  const unitGear = isPrintedUnitGear(definition);
  if (type === "unit" || unitGear) {
    played.unit += 1;
    if (token) played.tokenUnit += 1;
    else played.nonTokenUnit += 1;
  }
  if (type === "gear") {
    played.gear += 1;
    if (token) played.tokenGear += 1;
    else played.nonTokenGear += 1;
  }
  if (type === "spell") played.spell += 1;
  return played;
}

/**
 * The card-play counts of `seat` before the play event now being built: the
 * state's recorded counts plus the `cardPlayed` events of this same batch that
 * were emitted but not yet recorded by `recordTurnEvents`. `excludeItem` skips
 * the event of the play being built (a token emits it during its resolution).
 */
export function cardPlayCountsBefore(
  state: Pick<GameState, "turnCounters" | "cards">,
  seat: Seat,
  defs: CardDefinitionMap,
  events: readonly GameEvent[] | undefined,
  recordedEvents: number | undefined,
  excludeItem?: string,
): TurnCardPlayCounts {
  let counts: TurnCardPlayCounts = { ...state.turnCounters.cardPlayed[seat] };
  const start = recordedEvents ?? 0;
  for (const event of events?.slice(start) ?? []) {
    if (event.kind !== "cardPlayed" || event.seat !== seat) continue;
    if (excludeItem !== undefined && event.item === excludeItem) continue;
    const token = state.cards[event.card]?.token === true;
    counts = cardPlayCountsAfter(counts, defs[event.defId], token);
  }
  return counts;
}

export function emptyTurnCounters(): TurnCounters {
  return {
    cardPlayed: { p1: zeroCardPlays(), p2: zeroCardPlays() },
    targeted: { p1: [], p2: [] },
    energySpent: { p1: 0, p2: 0 },
    powerSpent: { p1: 0, p2: 0 },
    energySpentOnSpells: { p1: 0, p2: 0 },
    powerSpentOnSpells: { p1: 0, p2: 0 },
    discarded: { p1: 0, p2: 0 },
    recycled: { p1: 0, p2: 0 },
    banished: { p1: 0, p2: 0 },
    xpGained: { p1: 0, p2: 0 },
    moved: { p1: 0, p2: 0 },
    combatStarted: { p1: 0, p2: 0 },
    combatEnded: { p1: 0, p2: 0 },
    unitDied: { p1: 0, p2: 0 },
    gearDied: { p1: 0, p2: 0 },
    tokenDied: { p1: 0, p2: 0 },
    hidden: { p1: 0, p2: 0 },
    drawn: { p1: 0, p2: 0 },
    heldPoints: { p1: 0, p2: 0 },
    damageDealtBySource: {},
    damageReceivedByUnit: {},
    events: {},
    abilityPlayed: {},
  };
}

export function cloneTurnCounters(counters: TurnCounters): MutableTurnCounters {
  return JSON.parse(JSON.stringify(counters)) as MutableTurnCounters;
}

/** The seat an event is about, when it carries one (for the raw per-kind tally). */
function rawEventSeat(event: GameEvent): Seat | null {
  switch (event.kind) {
    case "unitKilled":
      return event.owner;
    case "banished":
    case "unitMoved":
    case "exhausted":
    case "readied":
    case "stunned":
    case "becameEmpowered":
    case "countersChanged":
      return event.by;
    case "returnedToHand":
    case "hiddenRemoved":
    case "leftBoard":
      return event.owner;
    case "tokenCeasedToExist":
      return event.seat;
    case "combatStarted":
      return event.attacker;
    case "combatEnded":
      return event.result === "noResult" ? null : event.result.winner;
    case "phaseStarted":
    case "stepStarted":
      return null;
    case "turnStarted":
      return event.turnPlayer;
    case "battlefieldControlLost":
    case "controlEstablished":
    case "scored":
    case "finalPointDenied":
    case "cardHidden":
      return event.seat;
    case "showdownStarted":
      return event.focus;
    case "focusPassed":
      return event.from;
    case "unitDesignated":
      return event.seat;
    case "combatDamageAssigned":
      return event.seat;
    case "damageDealt":
      return event.responsible;
    case "controllerChanged":
      return event.to;
    case "revealed":
    case "looked":
    case "predicted":
    case "burned":
    case "drew":
    case "discarded":
    case "recycled":
    case "cardsDrawn":
    case "xpChanged":
    case "runesChanneled":
    case "mulligan":
    case "pointsGained":
    case "pointsLost":
    case "runeActivated":
    case "abilityActivated":
    case "cardPlayed":
    case "targeted":
    case "attached":
      return event.seat;
    default:
      return "seat" in event ? (event.seat as Seat) : null;
  }
}

export interface TurnEventInfo {
  readonly defs: CardDefinitionMap;
  /** The state after the events (for token flags and target types). */
  readonly state: GameState;
  /** The state right before the events, for a killed unit's controller. */
  readonly before?: GameState;
}

function defType(defs: CardDefinitionMap, defId: string | undefined) {
  return defId === undefined ? null : (defs[defId]?.type ?? null);
}

/** Record one event into mutable turn counters. */
export function applyTurnEvent(
  counters: MutableTurnCounters,
  event: GameEvent,
  info: TurnEventInfo,
): void {
  // 420.4.a: the trigger event is not a rule event; `cardPlayed` counted the
  // play at finalization (420.4.b).
  if (event.kind === "cardResolved") return;
  const seat = rawEventSeat(event);
  if (seat !== null) {
    const byKind = (counters.events[event.kind] ??= { p1: 0, p2: 0 });
    byKind[seat] += 1;
  }
  switch (event.kind) {
    case "cardPlayed": {
      const definition = info.defs[event.defId];
      const token = info.state.cards[event.card]?.token === true;
      for (const tag of definition?.tags ?? []) {
        const key = `playedTag:${tag}`;
        const bySeat = (counters.events[key] ??= { p1: 0, p2: 0 });
        bySeat[event.seat] += 1;
      }
      counters.cardPlayed[event.seat] = {
        ...cardPlayCountsAfter(counters.cardPlayed[event.seat], definition, token),
      };
      return;
    }
    case "targeted": {
      const sourceCardType =
        event.sourceDefId !== undefined
          ? defType(info.defs, event.sourceDefId)
          : event.source !== null
            ? defType(info.defs, info.state.cards[event.source]?.defId)
            : null;
      const list = counters.targeted[event.seat];
      for (const target of event.targets) {
        const snapshot = event.snapshot?.find((entry) => entry.target === target);
        const card = info.state.cards[target] ?? info.before?.cards[target];
        const type =
          snapshot?.defId !== undefined
            ? defType(info.defs, snapshot.defId)
            : defType(info.defs, card?.defId);
        list.push({
          target,
          owner: snapshot?.owner ?? card?.owner ?? event.seat,
          controller: snapshot?.controller ?? card?.controller ?? event.seat,
          type,
          sourceType: event.sourceType,
          sourceCardType,
        });
      }
      return;
    }
    case "damageDealt":
      counters.damageReceivedByUnit[event.target] =
        (counters.damageReceivedByUnit[event.target] ?? 0) + event.amount;
      return;
    case "drew":
    case "cardsDrawn":
      counters.drawn[event.seat] += event.cards.length;
      return;
    case "discarded":
      counters.discarded[event.seat] += event.cards.length;
      return;
    case "recycled":
      counters.recycled[event.seat] += event.count;
      return;
    case "banished":
      counters.banished[event.by] += 1;
      return;
    case "xpChanged":
      if (event.amount > 0) counters.xpGained[event.seat] += event.amount;
      return;
    case "unitMoved":
      counters.moved[event.by] += 1;
      return;
    case "combatStarted":
      counters.combatStarted[event.attacker] += 1;
      return;
    case "combatEnded":
      if (event.result !== "noResult") counters.combatEnded[event.result.winner] += 1;
      return;
    case "unitKilled": {
      const controller =
        info.before?.cards[event.unit]?.controller ??
        event.lookBack?.card.controller ??
        event.owner;
      counters.unitDied[controller] += 1;
      // What died: a token (it has no card to look up in the Trash) and/or a gear (Piltovan Demolisher, Singed).
      const dead = event.lookBack?.card ?? info.before?.cards[event.unit];
      if (dead?.token === true || event.lookBack !== undefined) counters.tokenDied[controller] += 1;
      if (dead !== undefined && defType(info.defs, dead.defId) === "gear")
        counters.gearDied[controller] += 1;
      return;
    }
    case "cardHidden":
      counters.hidden[event.seat] += 1;
      return;
    default:
      return;
  }
}

/** Advance the turn counters for every event of a settled batch, in order. */
export function recordTurnEvents(
  draft: Draft<GameState>,
  events: readonly GameEvent[],
  defs: CardDefinitionMap,
  before?: GameState,
): void {
  const counters = draft.turnCounters as unknown as MutableTurnCounters;
  for (const event of events) {
    if (event.kind === "exhausted" && event.implicit === true) continue;
    applyTurnEvent(counters, event, { defs, state: draft as GameState, before });
  }
}

/** Record Energy/Power actually paid from a Rune Pool (356). */
export function recordSpent(
  draft: Draft<GameState>,
  seat: Seat,
  spent: { readonly energy: number; readonly power: number },
  onSpell = false,
): void {
  const counters = draft.turnCounters as unknown as MutableTurnCounters;
  counters.energySpent[seat] += spent.energy;
  counters.powerSpent[seat] += spent.power;
  if (onSpell) {
    counters.energySpentOnSpells[seat] += spent.energy;
    counters.powerSpentOnSpells[seat] += spent.power;
  }
}

/** The count a `firstTime` condition reads for `event` and `seat`. */
export function turnCounterValue(
  counters: TurnCounters,
  event: TurnCounterEvent,
  seat: Seat,
): number {
  switch (event) {
    case "cardPlayed":
      return counters.cardPlayed[seat].total;
    case "unitPlayed":
      return counters.cardPlayed[seat].unit;
    case "gearPlayed":
      return counters.cardPlayed[seat].gear;
    case "spellPlayed":
      return counters.cardPlayed[seat].spell;
    case "drawn":
      return counters.drawn[seat];
    case "targeted":
      return counters.targeted[seat].length;
    case "energySpent":
      return counters.energySpent[seat];
    case "powerSpent":
      return counters.powerSpent[seat];
    case "discarded":
      return counters.discarded[seat];
    case "recycled":
      return counters.recycled[seat];
    case "banished":
      return counters.banished[seat];
    case "xpGained":
      return counters.xpGained[seat];
    case "moved":
      return counters.moved[seat];
    case "combatStarted":
      return counters.combatStarted[seat];
    case "combatEnded":
      return counters.combatEnded[seat];
    case "unitDied":
      return counters.unitDied[seat];
    case "gearDied":
      return counters.gearDied[seat];
    case "tokenDied":
      return counters.tokenDied[seat];
    case "cardHidden":
      return counters.hidden[seat];
  }
}

/** The `cardPlayed` occurrence count a `first`/`nth` trigger reads from `plays`. */
export function cardPlayedCountForTrigger(
  plays: TurnCardPlayCounts,
  trigger: TriggerCondition,
): number {
  const type = trigger.filter?.type;
  if (type === "unit" || type === "gear" || type === "spell") {
    if (trigger.filter?.token === true) {
      if (type === "unit") return plays.tokenUnit;
      if (type === "gear") return plays.tokenGear;
      return 0;
    }
    if (trigger.filter?.token === false) {
      if (type === "unit") return plays.nonTokenUnit;
      if (type === "gear") return plays.nonTokenGear;
    }
    return plays[type];
  }
  return plays.total;
}

/**
 * The running count a `first`/`nth` trigger reads for its event: only events
 * matching its player and basic filter (card type, target controller) count.
 */
export function countForTriggerOrdinal(
  counters: TurnCounters,
  trigger: TriggerCondition,
  event: GameEvent,
  controller: Seat,
): number {
  const relative =
    trigger.player === "you"
      ? controller
      : trigger.player === "opponent"
        ? opponentOf(controller)
        : null;
  switch (event.kind) {
    case "cardPlayed":
      return cardPlayedCountForTrigger(counters.cardPlayed[relative ?? event.seat], trigger);
    case "drew":
    case "cardsDrawn":
      return counters.drawn[relative ?? event.seat];
    case "unitKilled": {
      if (trigger.filter?.controller === "friendly") return counters.unitDied[controller];
      if (trigger.filter?.controller === "enemy") return counters.unitDied[opponentOf(controller)];
      const seat = relative ?? event.owner;
      return counters.unitDied[seat];
    }
    case "unitMoved":
      return counters.moved[relative ?? event.by];
    case "discarded":
      return counters.discarded[relative ?? event.seat];
    case "recycled":
      return counters.recycled[relative ?? event.seat];
    case "banished":
      return counters.banished[relative ?? event.by];
    case "xpChanged":
      return counters.xpGained[relative ?? event.seat];
    case "cardHidden":
      return counters.hidden[relative ?? event.seat];
    default: {
      const seat = relative ?? rawEventSeat(event);
      if (seat === null) return 0;
      return counters.events[trigger.event]?.[seat] ?? 0;
    }
  }
}
