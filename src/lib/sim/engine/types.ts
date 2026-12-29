/**
 * The data model of a Riftbound match (Core Rules rev. 2026-10-09).
 *
 * Everything here is plain, serializable data: the whole match is one
 * `GameState` value that only `applyIntent` changes. Cards are tracked as
 * instances (`CardInstance`) keyed by id in `GameState.cards`; zones hold ids.
 */

import type {
  Ability,
  AdditionalCostSpec,
  BoundValue,
  ChooseNameStep,
  CopyDuration,
  ExecutorFrame,
  KeywordInstance,
  ObjectFilter,
  ResolvedEffectOp,
  Step,
  TriggeredAbility,
} from "./dsl";
import type { ReplacementEffect } from "./replacement";
import type { RngState } from "./rng";

/* ---------------------------------------------------------------- */
/*  Seats and domains                                               */
/* ---------------------------------------------------------------- */

export const SEATS = ["p1", "p2"] as const;
export type Seat = (typeof SEATS)[number];

export function opponentOf(seat: Seat): Seat {
  return seat === "p1" ? "p2" : "p1";
}

/** The six domains (134), with the letter used for their symbol. */
export const DOMAINS = ["fury", "calm", "mind", "body", "chaos", "order"] as const;
export type Domain = (typeof DOMAINS)[number];

export const DOMAIN_SYMBOLS: Readonly<Record<Domain, string>> = {
  fury: "R",
  calm: "G",
  mind: "B",
  body: "O",
  chaos: "P",
  order: "Y",
};

/**
 * One Power symbol of a cost (131.3): a domain's symbol, `C` the Power of the
 * card's own domain (135.2.e.6) or `A` Power of any domain (135.2.e.5).
 * `resolveSymbols` turns `C` into what it means for a given card.
 */
export type PowerSymbol = Domain | "C" | "A";

/** Every Power symbol, domains first in `DOMAINS` order. */
export const POWER_SYMBOLS = [...DOMAINS, "C", "A"] as const satisfies readonly PowerSymbol[];

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

/**
 * Id of one card instance. A card gets a new id whenever it moves to or from
 * a non-board zone (124): it becomes a new object, so old references (a
 * target on the chain) stop matching it.
 */
export type CardInstanceId = string & { readonly __brand: "CardInstanceId" };

export const cardInstanceId = (value: string): CardInstanceId => value as CardInstanceId;

export const CARD_TYPES = ["unit", "gear", "spell", "rune", "battlefield", "legend"] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const CARD_SUPERTYPES = ["champion", "signature", "basic", "token"] as const;
export type CardSupertype = (typeof CARD_SUPERTYPES)[number];

/** When a card may be played outside the normal timing: Action or Reaction. */
export type CardTiming = "action" | "reaction";

/**
 * The printed card, the minimum Phase 1 needs. The card script DSL (Phase 3)
 * extends it with abilities.
 */
export interface CardDefinition {
  readonly id: string;
  readonly name: string;
  readonly type: CardType;
  /** A printed Unit-Gear: both a Gear and a Unit (Patched Porobot). */
  readonly unitGear?: true;
  readonly supertype?: CardSupertype;
  readonly domains: readonly Domain[];
  /** Energy part of the cost (131). */
  readonly energyCost: number;
  /** Power part of the cost: one entry per Power symbol to pay (131.3). */
  readonly powerCost: readonly PowerSymbol[];
  /** Printed Might (143.2), units only. */
  readonly might?: number;
  /**
   * @deprecated A printed [Action] or [Reaction]: read it through `timingOf`
   * (`keywords.ts`), which counts it as a printed keyword. New definitions
   * put the keyword in `keywords`.
   */
  readonly timing?: CardTiming;
  readonly tags: readonly string[];
  /**
   * A spell's instructions, executed top to bottom when it resolves
   * (359.3.d, 135.2.b). Absent: the spell has no effect. Only spells read
   * it: the printed instructions of a permanent entering the board (359.2.b)
   * are not executed yet.
   */
  readonly effect?: Step;
  /** The card's abilities, from its script (360–362). */
  readonly abilities?: readonly Ability[];
  /**
   * "As you play me": a choice made while the card is played (step 2), before
   * it enters the board (e.g. naming a tag). The `chooseName` step persists
   * its answer on the card object (`persist`).
   */
  readonly asPlayed?: ChooseNameStep;
  /** 136: appended to the Top-Most Card's Rules Text while Attached. */
  readonly effectText?: readonly Ability[];
  /** 137: added to the Top-Most Card's Might while Attached. */
  readonly mightBonus?: number;
  /** The card's own keywords (135.2, 805–832). */
  readonly keywords?: readonly KeywordInstance[];
  /** Printed additional costs of playing the card (204.2, 356.2): `costs.ts`. */
  readonly additionalCosts?: readonly AdditionalCostSpec[];
  /**
   * 427.1.b.1: "I can have any number of buffs." Without it a unit gets no second
   * Buff; with it each `buff` step adds another `buff` counter.
   */
  readonly anyNumberOfBuffs?: true;
  /**
   * "I can be [Empowered] up to N times" (442, 828): how many times the object
   * may be Empowered before the Empower ability no longer applies. Default 1.
   */
  readonly empowerLimit?: number;
}

export type CardDefinitionMap = Readonly<Record<string, CardDefinition>>;

/** One card in the match. Owner (127) and controller (191) are separate. */
export interface CardInstance {
  readonly id: CardInstanceId;
  readonly defId: string;
  /** Players allowed to see this object in a hidden zone; reset with its id (124). */
  readonly seenBy?: readonly Seat[];
  readonly owner: Seat;
  readonly controller: Seat;
  readonly exhausted: boolean;
  readonly attachedTo?: CardInstanceId;
  /** `turn.number` em que foi anexado (436): lido por `condition.attachedThisTurn` (Brutalizer). */
  readonly attachedTurn?: number;
  readonly attachments?: readonly CardInstanceId[];
  /** Tokens can be played but do not count as cards (185, 812.1.c). */
  readonly token?: true;
  /** Damage marked on it (142.4); 0 off the board. */
  readonly damage: number;
  /** How much of `damage` each player marked (142.3.b: "your damage"). */
  readonly damageBy: Partial<Record<Seat, number>>;
  /** The last damage marked on it, for the kill attribution of 429.5.c; null when healed. */
  readonly lastDamage: DamageInfo | null;
  /**
   * 482: when this object came to be (124), from `GameState.nextTimestamp`:
   * for a permanent, when it entered the board (359.2.a), which orders its
   * passives. Absent for the objects of the setup, older than any timestamp.
   */
  readonly timestamp?: number;
  /**
   * 424.1.a: Stunned is a binary state; absent means not stunned. A new object
   * (124) is never stunned. It ends in step 3d of the Ending Special Cleanup
   * (424.1.a.2, `cleanup.ts`).
   */
  readonly stunned?: boolean;
  /** 442: Empowered is binary and does not persist on a new object (124). */
  readonly empowered?: boolean;
  /**
   * How many times this object is Empowered ("Empowered three times", Kayle -
   * Justified). Absent means 1 while `empowered` is true; a new object (124)
   * loses it.
   */
  readonly empowerTimes?: number;
  /**
   * The counters on it (741–749), by type: how many of each. Buffs are the
   * `buff` counters (701–705). Counters have no controller (749) and a new
   * object has none (705, 748), so absent means none.
   */
  readonly counters?: Readonly<Record<string, number>>;
  /** How many times this unit Moved this turn (`unitMoved` events); reset when a turn starts. */
  readonly movesThisTurn?: number;
  /** The turn this card was put into a Facedown Zone (an extra slot, Bandle Tree). */
  readonly hiddenOnTurn?: number;
  /** 112: the deck's Chosen Champion, followed when it changes zones (Hallowed Tomb). */
  readonly chosenChampion?: true;
  /**
   * Tags this object gained while it stayed in play (135.2: "I gain that tag").
   * The effective tags are the printed ones plus these, through `tagsOf`; a
   * new object (124) has none. Public.
   */
  readonly addedTags?: readonly string[];
  /** The tag this object named ("name a tag", The List). Public; absent on a new object. */
  readonly namedTag?: string;
  /** The card name this object named ("name a spell", Fallen Feline). Public; absent on a new object. */
  readonly namedCard?: string;
  /**
   * A permission to play this card from another zone granted by its own effect
   * while it is on the Chain (Death from Below, #412). When the card leaves the
   * Chain for that zone, the new object it becomes keeps it (124, `moveCard`);
   * leaving that zone is a new object without it.
   */
  readonly grantedPlayFrom?: GrantedPlayFrom;
}

/**
 * An activated ability a player Finalized this turn, by the source's current
 * id (or null once the source went to a hidden zone). Read by
 * `firstPlayedThisTurn` cost modifiers with `appliesTo: "activated"`.
 */
export interface ActivatedAbilityRecord {
  readonly sourceId: CardInstanceId | null;
  readonly abilityId: string;
}

/** Cards played by one seat this turn, by type and token status (E12). */
export interface TurnCardPlayCounts {
  readonly total: number;
  readonly unit: number;
  readonly gear: number;
  readonly spell: number;
  readonly token: number;
  readonly tokenUnit: number;
  readonly tokenGear: number;
  readonly nonTokenUnit: number;
  readonly nonTokenGear: number;
}

/** One target chosen by a spell or ability this turn, with the facts a condition reads (E12). */
export interface TargetedChoiceRecord {
  readonly target: CardInstanceId;
  readonly owner: Seat;
  readonly controller: Seat;
  readonly type: CardType | null;
  readonly sourceType: "spell" | "ability";
  readonly sourceCardType: CardType | null;
}

/**
 * Turn history counters (E12, Rules 315–317, 383.3.e/386, 356, 414, 423,
 * 437, 823): what each seat did or what happened to its objects this turn.
 * Everything is reset when any turn starts (including an Additional Turn).
 * Public and deterministic: only derived from game events and payments.
 */
export interface TurnCounters {
  readonly cardPlayed: Readonly<Record<Seat, TurnCardPlayCounts>>;
  readonly targeted: Readonly<Record<Seat, readonly TargetedChoiceRecord[]>>;
  readonly energySpent: Readonly<Record<Seat, number>>;
  readonly powerSpent: Readonly<Record<Seat, number>>;
  readonly energySpentOnSpells: Readonly<Record<Seat, number>>;
  readonly powerSpentOnSpells: Readonly<Record<Seat, number>>;
  readonly discarded: Readonly<Record<Seat, number>>;
  readonly recycled: Readonly<Record<Seat, number>>;
  readonly banished: Readonly<Record<Seat, number>>;
  readonly xpGained: Readonly<Record<Seat, number>>;
  readonly moved: Readonly<Record<Seat, number>>;
  readonly combatStarted: Readonly<Record<Seat, number>>;
  readonly combatEnded: Readonly<Record<Seat, number>>;
  readonly unitDied: Readonly<Record<Seat, number>>;
  /** Gear that died under each seat's control this turn (a token gear counts). */
  readonly gearDied: Readonly<Record<Seat, number>>;
  /** Tokens (unit or gear) that died under each seat's control this turn. */
  readonly tokenDied: Readonly<Record<Seat, number>>;
  readonly hidden: Readonly<Record<Seat, number>>;
  readonly drawn: Readonly<Record<Seat, number>>;
  /** Points each seat scored from Holding this turn (471.2, 473.1). */
  readonly heldPoints: Readonly<Record<Seat, number>>;
  /** How many times each source object has dealt damage this turn. */
  readonly damageDealtBySource: Readonly<Record<string, number>>;
  /** How much damage each unit has been dealt this turn, even if healed since. */
  readonly damageReceivedByUnit: Readonly<Record<string, number>>;
  /** Raw count per event kind and seat, for `firstTime`/`nth` on any event. */
  readonly events: Readonly<Record<string, Readonly<Record<Seat, number>>>>;
  /**
   * Times each triggered ability was put on the chain this turn, by
   * `seat:defId:abilityId` ("the third time you've played this ability").
   */
  readonly abilityPlayed: Readonly<Record<string, number>>;
}

/** A permission granted by a card's own effect to play it from another zone (#412). */
export interface GrantedPlayFrom {
  readonly zone: "trash" | "banishment";
  /** Base cost replacing the printed cost ("for [A]"), when the permission names one. */
  readonly baseCost?: Cost;
}

/** Who and what dealt one instance of damage (418.6). */
export interface DamageInfo {
  /** The object that dealt it (418.6.a); null when none applies. */
  readonly source: CardInstanceId | null;
  /**
   * Every object that dealt it, when the Deal names them per hit (418.6: one
   * or more; Combat damage has the opposing units, 418.6.c.1); `source` is
   * the first. Absent otherwise.
   */
  readonly sources?: readonly CardInstanceId[];
  /** The player who marked it: the one responsible for the Deal (142.3.a, 418.6.b.4). */
  readonly responsible: Seat;
  /** Combat damage, dealt by the units in a Combat (418.6.c). */
  readonly combat: boolean;
  /** The kind of source that dealt it, when an effect or a spell did. */
  readonly sourceType?: "spell" | "ability";
}

/**
 * Why a unit is killed (429.1–429.2): an instruction ("kill a unit") or the
 * lethal damage check of the Cleanup (323.4).
 */
export type KillCause = "instruction" | "lethal";

/* ---------------------------------------------------------------- */
/*  Zones                                                           */
/* ---------------------------------------------------------------- */

/**
 * A player's zones (107, 108). Decks are ordered, top = index 0 (their order is
 * secret, 108.4.e, 108.5.d); trash, banishment and hand have no meaningful
 * order (108.2.c, 108.6.d, 108.7.d).
 */
export interface PlayerZones {
  readonly mainDeck: readonly CardInstanceId[];
  readonly runeDeck: readonly CardInstanceId[];
  readonly hand: readonly CardInstanceId[];
  readonly trash: readonly CardInstanceId[];
  readonly banishment: readonly CardInstanceId[];
  /** Permanents and runes the player controls (107.1). */
  readonly base: readonly CardInstanceId[];
  readonly championZone: readonly CardInstanceId[];
  readonly legendZone: readonly CardInstanceId[];
  /** Neeko's extra legends chosen at deck construction (public), outside play until chosen. */
  readonly sideLegends?: readonly CardInstanceId[];
  /**
   * The player's collection (Journey to the Freljord): cards the player owns outside the
   * game, chosen at deck construction. Private to the owner (hidden from the opponent).
   */
  readonly collection?: readonly CardInstanceId[];
  readonly points: number;
  /** 728–733: the player's XP, public (729.2), with no limit (733); absent means 0. */
  readonly xp?: number;
}

/**
 * Where a permanent is (197–200): a characteristic of it. The Base is a
 * Location (107.1); each battlefield is one, named by its card's instance id
 * (a battlefield never moves, 170, so the id is stable). A Facedown Zone is
 * not a Location (107.3.e).
 */
export type Location =
  | { readonly kind: "base"; readonly seat: Seat }
  | { readonly kind: "battlefield"; readonly id: CardInstanceId };

/** Where a permanent sat on the board: a Base, or a unit or gear slot of a battlefield (by index). */
export type BoardPlace =
  | { readonly zone: "base"; readonly seat: Seat }
  | {
      readonly zone: "battlefield";
      readonly battlefield: number;
      readonly slot: "units" | "gear";
    };

/**
 * One battlefield of the Battlefield Zone (107.2, 170) with its Facedown Zone
 * (107.3) and its control (190).
 */
export interface BattlefieldState {
  /** The battlefield card itself; its instance id is the battlefield's id. */
  readonly card: CardInstanceId;
  /** The player who put it in (170). Battlefields are not permanents. */
  readonly owner: Seat;
  /**
   * Who controls the battlefield (190.2), null when uncontrolled. Not the
   * battlefield card's `controller` field, which is just its owner.
   */
  readonly controller: Seat | null;
  /**
   * The player who applied the Contested status (190.3), null when not
   * Contested. Kept for the Cleanup; effects cannot read it (190.3.d).
   */
  readonly contestedBy: Seat | null;
  /** Units at this battlefield (its Location). */
  readonly units: readonly CardInstanceId[];
  /**
   * Non-unit permanents at this battlefield (gear, or runes if an effect puts
   * one there). Cleanup step 5 recalls unattached gear without Deploy
   * (323.6, 459.1).
   */
  readonly gear: readonly CardInstanceId[];
  /** The Facedown Zone: one card at most (107.3.b), controlled by the battlefield's controller (107.3.c). */
  readonly facedown: CardInstanceId | null;
  /** Extra cards hidden here by "hide an additional card here" (Bandle Tree). */
  readonly facedownExtra?: readonly CardInstanceId[];
  /**
   * The battlefield card this token battlefield replaced (Ivern's Brush), kept
   * out of play so it can be swapped back and conservation still accounts for it.
   */
  readonly replacedCard?: CardInstanceId;
  /**
   * The turn number (`TurnState.number`) in which the card now in the Facedown
   * Zone was put there; set and cleared with it by `moveCard`. A Hidden card
   * may be played from the next turn on (811.1.b). Public: the opponent saw
   * the Hide.
   */
  readonly hiddenOnTurn?: number;
  /**
   * A Showdown or Combat is Staged here (323.7–323.9) and waits to start
   * (323.11–323.13). Only one is ongoing at a time (462), so the ongoing one
   * lives in `GameState.showdown`, not here.
   */
  readonly staged: BattlefieldStaged;
}

/** What is Staged at a battlefield (323.7–323.9). */
export interface BattlefieldStaged {
  /** 323.7: a Showdown is Staged here. */
  readonly showdown: boolean;
  /** 323.8–323.9: a Combat is Staged here. */
  readonly combat: boolean;
}

/** 466.2.c: the designation of a unit in a Combat. */
export type CombatDesignation = "attacker" | "defender";

/** The Steps of Combat (465–468): Combat Showdown (466), Combat Damage (467), Resolution (468). */
export type CombatStep = "showdown" | "damage" | "resolution";

/**
 * An ongoing Combat (461–468), always inside the ongoing Showdown, which is
 * then a Combat Showdown (462.1, 466.2). Public.
 */
export interface CombatState {
  /** 466.2.c.1: the Attacker, the player whose units applied Contested. */
  readonly attacker: Seat;
  /** 466.2.c.2: the Defender, the player who did not apply Contested. */
  readonly defender: Seat;
  /**
   * 466.2.c.3, 323.2: the units designated Attacker or Defender, by id. Every
   * key is a unit at the Combat's battlefield (checked by `assertConservation`),
   * so a unit that dies or leaves (new id, 124) must lose its key in the same
   * Cleanup, not only those at other Locations (323.2).
   */
  readonly designations: Readonly<Record<CardInstanceId, CombatDesignation>>;
  /** 465: the current Step of Combat. */
  readonly step: CombatStep;
  /**
   * 468.3.d: units were recalled in step 3d of the Combat Cleanup
   * (`recallAttackers`), so the Combat has "No Result". Absent until then.
   */
  readonly recalled?: boolean;
  /** 468.3: the Combat Result, set by its Task in the Resolution Step. Absent until then. */
  readonly result?: CombatResult;
  /**
   * 468: Combat Damage assigned beyond lethal by each player in this Combat
   * (`combatDamageAssigned.excess`), by seat. Absent until the first excess is assigned.
   */
  readonly excessDamage?: Readonly<Record<Seat, number>>;
}

/**
 * 468.3: the result of a Combat. A player won it (468.3.a) and the other lost
 * it (468.3.b), or there is "No Result" (468.3.d).
 */
export type CombatResult = { readonly winner: Seat; readonly loser: Seat } | "noResult";

/**
 * The ongoing Showdown (344–348), Combat or not. A Showdown State exists
 * exactly while this is set (343.1). There is at most one (462, 323.11). Public.
 */
export interface ShowdownState {
  /** The battlefield (its card's id) where it happens (323.11, 462). */
  readonly battlefield: CardInstanceId;
  /** A Non-Combat Showdown (348.2) or a Combat Showdown (466, 348.1). */
  readonly kind: "nonCombat" | "combat";
  /** 345, 466.2.c.1: who holds Focus; null when nobody does. */
  readonly focus: Seat | null;
  /** 347.2: the players who passed Focus in sequence; all of them passing closes it (348). */
  readonly focusPasses: readonly Seat[];
  /** Set exactly when `kind` is `combat`. */
  readonly combat: CombatState | null;
  /**
   * [United]: the seats that had 2+ units at the battlefield when the Showdown
   * began. Fixed at the start; a Non-Combat Showdown that becomes a Combat
   * keeps it. Public (it is read off the board).
   */
  readonly united?: readonly Seat[];
}

/**
 * The last Combat that ended, kept after the Combat closes so triggers queued
 * after its events can still read its result, attacker and excess damage.
 * Public.
 */
export interface CombatSummary {
  readonly battlefield: CardInstanceId;
  readonly attacker: Seat;
  readonly defender: Seat;
  readonly result: CombatResult;
  readonly excessDamage: Readonly<Record<Seat, number>>;
}

/** Id of one Chain Item, unique in the match (derived from `nextInstance`). */
export type ChainItemId = string & { readonly __brand: "ChainItemId" };

export const chainItemId = (value: string): ChainItemId => value as ChainItemId;

/**
 * What a Chain Item carries: serializable data whose `type` names its handler
 * in `EngineRules.itemTypes` (`chain.ts`). The handler
 * finalizes and resolves the item; the engine never reads the rest.
 */
export interface ChainItemPayload {
  readonly type: string;
  readonly [key: string]: unknown;
}

/**
 * An item on the Chain (108.1, 327–331): a card being played or an ability.
 * It enters Pending and becomes Finalized (329, 401–401.1). A `card` item's
 * card sits in the chain zone under `sourceId`; an `ability` item's
 * `sourceId`, if any, is the object the ability comes from, which stays where
 * it is. An ability put on the chain by the finalization pipeline
 * (`finalize.ts`) also carries `abilityId` and `frame`.
 */
export interface ChainItem {
  readonly id: ChainItemId;
  readonly kind: "card" | "ability";
  readonly controller: Seat;
  readonly status: "pending" | "finalized";
  readonly sourceId?: CardInstanceId;
  readonly payload: ChainItemPayload;
  /** For an `ability` item: the ability (`Ability.id`) of the source's definition. */
  readonly abilityId?: string;
  /**
   * Who executes the item's effect and what was chosen while playing it (355:
   * targets, modes). Plain JSON, given to the DSL executor. A card item gets
   * one when it chooses something (its targets); without it, its controller
   * executes it with nothing chosen.
   */
  readonly frame?: ExecutorFrame;
  /**
   * How the item got on the chain, when it was not played or activated: a
   * triggered ability or an ability that Adds resources. A chain opened by
   * such an item does not pass Focus when it closes (346.1, 340.2.a). Absent
   * for a card played or an ability activated.
   */
  readonly origin?: ChainItemOrigin;
  /**
   * For an Add ability (430.2) whose effect waits on a decision: the Priority
   * and the passes in sequence when it was activated, given back when it
   * finishes resolving, since an Add never changes them.
   */
  readonly addRestore?: { readonly priority: Seat | null; readonly passes: readonly Seat[] };
  /**
   * A card item played from a zone other than the hand or the Champion Zone
   * (420.1.a, `play-from.ts`): "flow" (829.1.b: from the Trash for its Flow
   * cost, then banished when it leaves the chain) or "permission" (366.1, 355.2.b: an
   * effect lets it be played from there). Absent for a play from the hand,
   * the Champion Zone or the Facedown Zone. Public, like the item.
   */
  readonly playedVia?: PlayedVia;
  /**
   * A card played by an effect ("Recycle that spell after you play it",
   * "Banish it"): where it goes when it leaves the chain instead of the
   * default Trash. Public, like the item.
   */
  readonly afterPlay?: "recycle" | "banish";
  /** 356, 357: the total cost paid when the item was played (Energy and Power). Public. */
  readonly paidCost?: Cost;
  /**
   * 420.4.a: card-play counts of the seat just before this card was counted
   * (first/nth triggers read the ordinal of their own play when they trigger at
   * resolution). Public, like the item.
   */
  readonly playCountsBefore?: TurnCardPlayCounts;
}

/** How a card was played from outside the hand (`ChainItem.playedVia`). */
export type PlayedVia = "flow" | "permission";

/** The zone a card was played from (`ChainItem.payload.playedFrom`). */
export type PlayOrigin = "hand" | "championZone" | "facedown" | "trash" | "banishment" | "mainDeck";

/** 346.1: the ways an item gets on the chain that do not pass Focus when it closes. */
export type ChainItemOrigin = "triggered" | "add";

/**
 * The Chain (330.1: there is only one) and Priority (311–312). `items` is in
 * the order they were added, oldest first. `priority` is who may take
 * Discretionary Actions now (null: nobody, 312.1.b). `passes` are the players
 * who passed Priority in sequence since the last item was added (339.1).
 * Focus (313) only exists in a Showdown and lives in `GameState.showdown`.
 */
export interface ChainState {
  readonly items: readonly ChainItem[];
  readonly priority: Seat | null;
  readonly passes: readonly Seat[];
  /**
   * The `origin` of the item that opened the chain (the first one added to an
   * empty chain), absent when a card played or an ability activated opened
   * it or there is no chain. When the chain closes during a Showdown, Focus
   * passes only if this is absent (346, 346.1): a trigger added later, even
   * the last item to resolve, does not change who opened it.
   */
  readonly openedBy?: ChainItemOrigin;
  /**
   * The item resolving now (`GameState.resolving`). It stays on the chain
   * while its effect waits for a decision (412) and leaves once the effect
   * ends (340.1, 407.5).
   */
  readonly resolvingItem?: ChainItemId;
}

/** The phases of a turn, in order (314–317). */
export const GAME_PHASES = ["awaken", "beginning", "channel", "draw", "main", "ending"] as const;
export type GamePhase = (typeof GAME_PHASES)[number];

/**
 * Where the match is. Setup ends in `mulligan` (117) and then `ready`, waiting
 * for `startGame`; after that the match is always in one of the turn's phases.
 */
export type TurnPhase = "battlefield" | "turnOrder" | "mulligan" | "ready" | GamePhase;

/**
 * Interactive setup (#606), present only in a match created with
 * `setup: "interactive"`: each player secretly picks one of their three
 * battlefields (487.4), a fair coin toss picks who chooses the turn order (115)
 * and the winner goes first or second before the opening hands are drawn (116).
 * Gone from the state once the turn order is chosen.
 */
export interface SetupState {
  /** The battlefield definitions each seat may pick from; private to its owner. */
  readonly options: Readonly<Record<Seat, readonly string[]>>;
  /** Index into `options` of a seat's pick: private, null until the seat picks. */
  readonly picks: Readonly<Record<Seat, number | null>>;
  /** Public: who has already picked (never what). */
  readonly picked: Readonly<Record<Seat, boolean>>;
  /** The coin toss winner, who chooses the turn order; null until both picked. */
  readonly coinWinner: Seat | null;
  /** Practice (`GameConfig.firstPlayer`): this seat opens, so there is no coin toss. */
  readonly forcedFirst?: Seat;
  /** Series (#1487): the previous game's loser chooses the turn order. */
  readonly turnOrderChooser?: Seat;
}

/**
 * The steps of the phases that have them: Beginning (315.2.a–b) and Ending
 * (317.1–317.2). `null` in a phase with no steps.
 */
export type TurnStep = "beginning" | "scoring" | "ending" | "expiration";

/** Turn bookkeeping. `number` is 0 until the first turn starts. */
export interface TurnState {
  readonly number: number;
  /** The player whose turn it is (302); the First Player during setup. */
  readonly turnPlayer: Seat;
  /** The First Player (115, 118), drawn at random during setup. */
  readonly firstPlayer: Seat;
  readonly phase: TurnPhase;
  readonly step: TurnStep | null;
  /**
   * 117, #1030: who still has to send their mulligan choice. Public and
   * simultaneous: both seats start pending and may choose in any order; the
   * choices stay hidden (`hiddenMulligan`) until both locked in. False for
   * both outside the mulligan.
   */
  readonly mulliganPending: Readonly<Record<Seat, boolean>>;
  /** How many turns each player has started, for "first Channel Phase" (487.7). */
  readonly turnsStarted: Readonly<Record<Seat, number>>;
  /**
   * The Additional Turns queued (734–738), by owner, in the order they will be
   * played: the most recently queued first (738 example), so the next one is
   * played right after the current turn. Absent when none is queued.
   */
  readonly extraTurns?: readonly Seat[];
  /**
   * Present while an Additional Turn is being played: `after` is the owner of
   * the regular turn it was inserted after, where the turn order picks up
   * once the queued extras are done (737).
   */
  readonly extraTurn?: { readonly after: Seat };
  /**
   * Where the walk between two Main Phases stopped (`turn.ts`), while a
   * trigger of the walk is on the chain or a decision is pending; absent
   * when no walk is under way.
   */
  readonly walk?: TurnWalk;
}

/**
 * The stages of the turn walk (`turn.ts`), in order: the Ending Phase of one
 * turn, then the Start of Turn of the next up to its Main Phase.
 */
export const WALK_STAGES = [
  "endingStep",
  "expirationStep",
  "expirationCheck",
  "turnStart",
  "beginningStep",
  "scoringStep",
  "channelPhase",
  "drawPhase",
  "mainPhase",
] as const;
export type WalkStage = (typeof WALK_STAGES)[number];

/** A turn walk under way: the next stage to run, plain data (JSON-safe). */
export interface TurnWalk {
  readonly next: WalkStage;
  /** The phase transition that opens `next` already happened (319.2). */
  readonly entered?: true;
  /** 317.2.f: an item went through FEPR during this Expiration Step. */
  readonly fepr?: true;
  /** 317.2.f: how many times this Expiration Step restarted. */
  readonly restarts?: number;
  /** `turnStart` begins turn 1 with the First Player (118, 302), not the next player. */
  readonly firstTurn?: true;
}

/**
 * Why the match ended: a concession, or a player reached the Victory Score
 * (194.2, 323.1, 474).
 */
export type GameEndReason = "concede" | "victory";

/* ---------------------------------------------------------------- */
/*  Resources                                                       */
/* ---------------------------------------------------------------- */

/**
 * How a restricted resource may be spent ("Spend this Energy only to play
 * spells", "Use only during showdowns"…): the usage restriction of an Add
 * (430, 381). It lives with the resource in the Rune Pool and ends when the
 * resource is spent or the pool empties (167).
 */
export type ResourceRestriction =
  "spells" | "gearOrGearAbilities" | "unitsOrUnitAbilities" | "unitsOrGear" | "showdowns";

/** What a cost is being paid for, to check a resource restriction (356, 430.3). */
export type ResourceUse =
  | { readonly kind: "playCard"; readonly cardType: CardType }
  | { readonly kind: "activatedAbility"; readonly sourceType: CardType }
  | { readonly kind: "triggeredAbility"; readonly sourceType: CardType }
  | { readonly kind: "other" };

/** The payment context: what is being paid for, and whether a Showdown is ongoing. */
export interface SpendContext {
  readonly use: ResourceUse;
  readonly inShowdown: boolean;
}

/** Resources added with a usage restriction, kept apart from the unrestricted pool. */
export interface RestrictedResource {
  readonly only: ResourceRestriction;
  readonly energy: number;
  readonly power: Partial<Record<Domain, number>>;
  readonly universal: number;
}

/**
 * A player's Rune Pool (166): the Energy and Power added and not yet spent.
 * Transient: every pool empties at the start of each Main Phase and at the
 * end of each turn, and what was not spent is lost (167). Energy and Power
 * added with a usage restriction (430) sit in `restricted` and only pay the
 * kind of cost the restriction allows.
 */
export interface RunePool {
  /** Energy (162): pays the Energy part of a cost only. */
  readonly energy: number;
  /** Power of each domain (163): pays a Power symbol of that domain. */
  readonly power: Readonly<Record<Domain, number>>;
  /** Universal Power: pays a Power symbol of any domain (163.2.b). */
  readonly universal: number;
  /** Restricted resources in Add order; absent when there are none. */
  readonly restricted?: RestrictedResource[];
}

/**
 * A cost to pay (131): an Energy amount plus one Power symbol per entry
 * (131.3). `C` and `A` are read against the paying card's domains
 * (`resolveSymbols`).
 */
export interface Cost {
  readonly energy: number;
  readonly power: readonly PowerSymbol[];
}

/* ---------------------------------------------------------------- */
/*  Tasks                                                           */
/* ---------------------------------------------------------------- */

/**
 * Why a Cleanup became an Outstanding Task: the triggers of 319, plus
 * `cleanupChanged` for the repeat of 322 / 324.2. Kept for logs and events.
 */
export const CLEANUP_REASONS = [
  /** 319.1: the game moved to or from an Open or Closed state. */
  "openClosedTransition",
  /** 319.2: the game moved between Phases. */
  "phaseTransition",
  /** 319.3: a Pending Item was added to the Chain. */
  "chainItemAdded",
  /** 319.4: a Pending Item became Finalized. */
  "chainItemFinalized",
  /** 319.5: a Chain Item was removed from the Chain. */
  "chainItemRemoved",
  /** 319.6: Game Objects entered or left the Board. */
  "boardChange",
  /** 319.7: the status (124.2: Exhausted, Readied, Stunned…) of Game Objects changed. */
  "statusChange",
  /** 319.8: a Move was completed. */
  "moveCompleted",
  /** 322, 324.2: the previous Cleanup changed the game state. */
  "cleanupChanged",
  /**
   * A continuous effect was added or expired outside a Cleanup (`addEffect`,
   * `expireThisCombatEffects`): a Might may have changed, so the lethal damage
   * check must run (142.4.b). Not a trigger of 319.
   */
  "effectsChanged",
  /**
   * 468.1, 468.6: the Combat Cleanup of the Resolution Step, and the one
   * after control is established there, before the Combat ends. Not a
   * trigger of 319.
   */
  "combatResolution",
] as const;
export type CleanupReason = (typeof CLEANUP_REASONS)[number];

/**
 * A Special Cleanup (324) adds steps defined by the rule that invokes it: the
 * Ending Special Cleanup (317.2) and the Combat Special Cleanup (468.1.a).
 */
export type SpecialCleanup = "ending" | "combat";

/**
 * A Cleanup as an Outstanding Task. A normal Cleanup collects every reason
 * marked while it waits in the queue.
 */
export interface CleanupTask {
  readonly kind: "cleanup";
  readonly special: SpecialCleanup | null;
  readonly reasons: readonly CleanupReason[];
}

/**
 * The Tasks of the Resolution Step after the Combat Cleanup (468.2–468.7):
 * determine the Combat Result (468.3), establish control (468.5) and end the
 * Combat (468.7). Each queues the next when it is done.
 */
export type CombatTaskStep = "result" | "control" | "end";

/** One Task of the Resolution Step, at the Combat's battlefield. */
export interface CombatTask {
  readonly kind: "combat";
  readonly step: CombatTaskStep;
  readonly battlefield: CardInstanceId;
}

/** An Outstanding Task (333–334): a Cleanup or a Task of the Resolution Step. */
export type PendingTask = CleanupTask | CombatTask;

/* ---------------------------------------------------------------- */
/*  Decisions                                                       */
/* ---------------------------------------------------------------- */

/** Id of one decision, unique in the match (derived from `nextInstance`). */
export type DecisionId = string & { readonly __brand: "DecisionId" };

export const decisionId = (value: string): DecisionId => value as DecisionId;

/** Plain JSON data: what options and continuation data are made of. */
export type DecisionValue =
  | string
  | number
  | boolean
  | null
  | readonly DecisionValue[]
  | { readonly [key: string]: DecisionValue };

/** One option offered to the deciding player (a battlefield id, a split…). */
export type DecisionOption = DecisionValue;

/** Serializable data a decision kind continues its Task from. */
export type DecisionData = { readonly [key: string]: DecisionValue };

/**
 * A choice the rules ask a player to make in the middle of a Task (412). Part
 * of that Task (333–335): while it is pending nobody has Priority and only
 * `decide` (from `seat`) and `concede` are accepted. `kind` names an entry of
 * `EngineRules.decisionKinds`, whose `resume` continues the Task from `resume`.
 */
export interface PendingDecision {
  readonly id: DecisionId;
  /** The player who decides. */
  readonly seat: Seat;
  readonly kind: string;
  /** The legal options; projected only to `seat` (the other seat sees how many). */
  readonly options: readonly DecisionOption[];
  /** The kind's parameters (`min`, `max`, `pick`…); both seats see them, so public data only. */
  readonly params: DecisionData;
  /** Continuation data for the kind's `resume` (engine-internal; not projected). */
  readonly resume: DecisionData;
}

/* ---------------------------------------------------------------- */
/*  Continuous effects (475–482)                                    */
/* ---------------------------------------------------------------- */

/**
 * The layers of 476–479: 1 Copy, 2 Trait-Altering (Base Might, controller…),
 * 3 Ability-Altering, 4 Arithmetic.
 */
export type EffectLayer = 1 | 2 | 3 | 4;

/**
 * What a continuous effect does, with the ops of the DSL (`EffectOp`):
 * `setBaseMight` (layer 2), `grantKeyword` and `removeKeyword` (layer 3,
 * 801.3) and `modifyMight` (layer 4). Layer 1 has no op yet. The other ops
 * (`modifyCost`, `permission`, `untargetable`) change how an object is
 * played or targeted, not its traits: they belong to no layer (`layer: null`)
 * and the rules that need them read them from `activeEffects`.
 */
export type ContinuousEffectOp = ResolvedEffectOp | ControlOp | CopyTraitsOp | CopyTextOp;

/**
 * Layer 1 (Copy, 479.1): `copyTraits` with a duration stores the copy snapshot
 * here and restores the previous definition when it ends. `originalDefId` is
 * the definition the target had right before this copy applied.
 */
export interface CopyTraitsOp {
  readonly kind: "copyTraits";
  readonly defId: string;
  readonly originalDefId: string;
}

/**
 * Copies a unit's rules text into an Equipment's Effect Text for as long as
 * the effect lasts (Svellsongur). Read by `attachedAbilities`; the latest
 * effect on the Equipment wins.
 */
export interface CopyTextOp {
  readonly kind: "copyText";
  readonly abilities: readonly Ability[];
}

/**
 * 191: temporary control. The `gainControl` step already wrote `seat` as the
 * controller of the card and keeps this effect only to give it back: when it
 * ends, a card still controlled by `seat` goes back to `restoreTo`. Not a
 * script op (a script asks for it with `gainControl` and a `duration`); it
 * belongs to no layer (`layer: null`), since the controller is read from the card.
 */
export interface ControlOp {
  readonly kind: "control";
  readonly seat: Seat;
  readonly restoreTo: Seat;
}

/**
 * When a continuous effect ends by itself: never, in the Ending Special
 * Cleanup (317.2.c) of this turn or of a later one (`endsAfterTurn`), at the
 * end of the Combat (468.7.c) or when its source leaves the board: the DSL's
 * `EffectDuration`, so a script's duration is stored as written. `whileActive`
 * is a passive ability's (365), or a Delayed Passive's (391.4): it is never
 * stored, so it lasts as long as the passive is active.
 */
export type ContinuousEffectDuration = CopyDuration | "whileActive";

/**
 * A continuous effect already created (by a spell, an ability or, through
 * `EngineRules.effectProviders`, a passive ability). Public.
 */
export interface ContinuousEffect {
  /** Unique in the match (`effect:<timestamp>` for stored ones, `passive:…` for passives). */
  readonly id: string;
  /** 482: the order of the effects of a layer; from `GameState.nextTimestamp`. */
  readonly timestamp: number;
  /** The object that created it. */
  readonly sourceId: CardInstanceId;
  /**
   * The object it affects, or a player (a passive "you may…", "your spells
   * cost…"). A new object (124) is not affected: the effect goes in the Cleanup.
   */
  readonly target: CardInstanceId | Seat;
  /** Its layer (479); null for an op outside the layers (see `ContinuousEffectOp`). */
  readonly layer: EffectLayer | null;
  readonly op: ContinuousEffectOp;
  readonly duration: ContinuousEffectDuration;
  /**
   * 479.4.b: the amount a limited `modifyMight` of a non-passive effect
   * applies, fixed when the effect was added. Absent when there is no limit.
   */
  readonly snapshot?: number;
  /**
   * `untilEndOfNextTurn`, `untilYourNextTurn`: the number of the turn in whose
   * Ending Special Cleanup it expires (317.2.c), fixed when it was added and
   * recalculated when an Additional Turn enters the queue (`queueExtraTurn`).
   */
  readonly endsAfterTurn?: number;
  /** For `untilYourNextTurn`: who "you" is, to recalculate the window. */
  readonly controller?: Seat;
  /**
   * 391.4: a one-shot effect of a consumed Delayed Passive (`window.once`) that
   * still applies to the card it was spent on while that card resolves.
   */
  readonly onlyFor?: CardInstanceId;
  /** 391.4: the played card must match this filter for the effect to apply ("the next spell"). */
  readonly onlyCards?: ObjectFilter;
}

/**
 * A Delayed Ability created by a `createDelayed` step (390–393), active while
 * its window is open. It belongs to no object (393): it works even after its
 * source left the board. Public, like the effects.
 */
export interface DelayedInstance {
  /** Unique in the match (`dl<n>`, from `nextInstance`). */
  readonly id: string;
  /** 482: when it was created; the timestamp of a Delayed Passive's effects. */
  readonly timestamp: number;
  /** The object whose effect created it (it may be gone, 393); "this", "me". */
  readonly sourceId: CardInstanceId;
  /**
   * The source's definition when it was created: of the card, or of the
   * resolving item when the source already left (a "when I die" trigger);
   * null when neither names one.
   */
  readonly defId: string | null;
  /** "You": the controller of the effect that created it. */
  readonly controller: Seat;
  /**
   * 359.3.f.3.a: what the creating effect had bound or targeted, read when the
   * ability was created; its steps and filters read them as `{ bound }`.
   */
  readonly bindings: Readonly<Record<string, BoundValue>>;
  readonly duration: DelayedInstanceDuration;
  /** The turn in whose Ending Special Cleanup it expires (317.2.c); absent when `permanent`. */
  readonly endsAfterTurn?: number;
  /** It ends after it triggers once (`DelayedAbility.window.once`). */
  readonly once?: true;
  /** For a `once` Delayed Passive: the filter the eligible played card must match. */
  readonly onceFilter?: ObjectFilter;
  /**
   * Created during the events being matched now: it only sees the events
   * after them (it did not exist before, 359.3.f.3.a). `queueTriggers`
   * clears it once those events were matched.
   */
  readonly fresh?: true;
  readonly ability: Ability;
}

export type DelayedInstanceDuration =
  | "thisTurn"
  | "untilEndOfNextTurn"
  | "untilYourNextTurn"
  | "untilYourNextEndingPhase"
  | "permanent";

/** What a Delayed Trigger that triggered carries to the chain (it has no printed ability). */
export interface DelayedTriggerData {
  /** The `DelayedInstance` that triggered. */
  readonly id: string;
  /** Its source's definition (`DelayedInstance.defId`). */
  readonly defId: string | null;
  readonly step: Step;
  /** 383.3.a: its "you may", decided when it is finalized. */
  readonly may?: true;
  readonly bindings: Readonly<Record<string, BoundValue>>;
}

/** A Reflexive Trigger waiting in `pendingTriggers` for its controller's order (389.1–389.2). */
export interface ReflexiveTriggerData {
  readonly step: Step;
  readonly may?: true;
  readonly bindings: Readonly<Record<string, BoundValue>>;
  readonly sourceType?: "spell" | "ability";
  readonly eventBattlefield?: CardInstanceId;
  /** Short English label for the trigger-order prompt ("Ready up to 2 runes"). */
  readonly label?: string;
}

export type GameStatus =
  | { readonly kind: "setup" }
  | { readonly kind: "playing" }
  | { readonly kind: "finished"; readonly winner: Seat; readonly reason: GameEndReason };

export interface GameState {
  /** Number of intents applied so far; `expectedSeq` is checked against it. */
  readonly seq: number;
  readonly rng: RngState;
  /** Counter the next `CardInstanceId` is derived from (deterministic, no crypto). */
  readonly nextInstance: number;
  readonly cards: Readonly<Record<CardInstanceId, CardInstance>>;
  readonly players: Readonly<Record<Seat, PlayerZones>>;
  readonly battlefields: readonly BattlefieldState[];
  readonly chain: ChainState;
  /** Outstanding Tasks, handled in order before anything else happens (333–334). */
  readonly pendingTasks: readonly PendingTask[];
  /**
   * A choice the Task being handled waits for (412), or null. While it is
   * set the Tasks stop and only `decide` and `concede` are accepted.
   */
  readonly pendingDecision: PendingDecision | null;
  /**
   * A Chain Item is resolving: no Cleanup may happen now, so a marked one only
   * waits in `pendingTasks` until the resolution ends (321).
   */
  readonly resolving: boolean;
  /** Each player's Rune Pool (166). */
  readonly runePools: Readonly<Record<Seat, RunePool>>;
  readonly turn: TurnState;
  readonly status: GameStatus;
  /** Points needed to win: 8 in a 1v1 Duel (487.3). */
  readonly victoryScore: number;
  /**
   * The ongoing Showdown or Combat (343–348, 462), null in a Neutral State.
   * Public. Staged ones are marked on each battlefield (`staged`).
   */
  readonly showdown: ShowdownState | null;
  /**
   * The battlefields (their card ids) each player Scored this turn: one Score
   * per battlefield per turn per player (472). Public.
   */
  readonly scoredThisTurn: Readonly<Record<Seat, readonly CardInstanceId[]>>;
  /**
   * The battlefields (their card ids) each player Conquered this turn: a Score
   * by Conquer, not by Hold (471.1, 472). Public, emptied when a turn starts.
   */
  readonly conqueredThisTurn: Readonly<Record<Seat, readonly CardInstanceId[]>>;
  /**
   * The cards each player Finalized on the chain this turn (329, 812.1.c), by
   * their current id: `moveCard` follows a card through its new ids (124), so
   * a Legion card on the board still knows it is one of them. A card that went
   * to a hidden zone becomes `null` (still a card played, no longer named).
   * Read by the "played another card this turn" condition. Emptied when a
   * turn starts. Public.
   */
  readonly finalizedThisTurn: Readonly<Record<Seat, readonly (CardInstanceId | null)[]>>;
  /**
   * The activated abilities each player Finalized on the chain this turn, by
   * the source's current id (`moveCard` follows it; `null` once hidden).
   * Read by the "first friendly gear activated ability each turn" modifiers.
   * Emptied when a turn starts. Public.
   */
  readonly activatedAbilitiesThisTurn: Readonly<Record<Seat, readonly ActivatedAbilityRecord[]>>;
  /**
   * How many units each player controlled when they died this turn. Emptied
   * when a turn starts. Public. Read by the "a unit has died this turn" condition.
   */
  readonly unitDeathsThisTurn: Readonly<Record<Seat, number>>;
  /**
   * How many units each player controlled when they died during that player's
   * own Beginning Phase this turn (315.2.a). Emptied when a turn starts.
   * Public. Read by the "died during your Beginning Phase this turn" condition.
   */
  readonly unitDeathsDuringBeginningThisTurn: Readonly<Record<Seat, number>>;
  /** Turn history counters (E12), reset when a turn starts. Public. */
  readonly turnCounters: TurnCounters;
  /** Server-only: identities behind the null entries, by seat and index (Legion, 812.1.c). */
  readonly hiddenFinalizedCards?: Readonly<Record<Seat, Readonly<Record<number, CardInstanceId>>>>;
  /**
   * #1030: the mulligan choices each seat already sent (117), hidden from
   * every projection until both seats lock in and the swaps resolve together.
   */
  readonly hiddenMulligan?: Readonly<Partial<Record<Seat, readonly CardInstanceId[]>>>;
  /**
   * The active replacement effects (367–371), applied by `perform`. The rule
   * interceptors (Burn Out) are always active. Script interceptors carry
   * server-only bindings and are omitted from projections.
   */
  readonly replacements: readonly ReplacementEffect[];
  /**
   * The stored continuous effects (475–482), in the order they were added.
   * Passive abilities are not here: `EngineRules.effectProviders` derives
   * them from the board. Public.
   */
  readonly effects: readonly ContinuousEffect[];
  /**
   * The timestamp (482) the next stored effect or new object gets
   * (`CardInstance.timestamp`).
   */
  readonly nextTimestamp: number;
  /**
   * How many times each limited ability was applied this turn (386.3, 371),
   * by `abilityUseKey(source, abilityId)`. Emptied when a turn starts. Public.
   */
  readonly abilityUses: Readonly<Record<string, number>>;
  /**
   * Triggered abilities that triggered and wait to go on the chain (383.3),
   * oldest first. They are put on the chain before anyone gains Priority
   * (334–336), and never while an item resolves (402.2, 321): the Turn
   * Player's first, each player ordering their own (383.3.d–383.3.d.1). Public.
   */
  readonly pendingTriggers: readonly PendingTrigger[];
  /**
   * #1422: Reflexive Triggers conditioned on a Deal's lethal damage ("If this
   * kills it"), waiting for the Cleanup that decides whether the unit dies or
   * a replacement saves it (388.2, 388.3). Each stores the damage and the unit;
   * only a death attributed to that damage puts the trigger on `pendingTriggers`.
   */
  readonly pendingKillTriggers?: readonly PendingKillTrigger[];
  /** The Delayed Abilities whose window is open (390–393), oldest first. Public. */
  readonly delayed: readonly DelayedInstance[];
  /**
   * Linked abilities (394–398): the objects an ability of a set affected, by
   * `linkKey(source, linkId)`, so another ability of the same set can refer
   * to them (`linkObjects`, `readLinked`). An object that changed zones is a
   * new one (124) and is no longer among them. Public.
   */
  readonly linked: Readonly<Record<string, readonly CardInstanceId[]>>;
  /** Interactive setup in progress (#606); absent in an auto setup and once it is done. */
  readonly setup?: SetupState;
  /** The last Combat that ended, for triggers queued after its events. Public. */
  readonly lastCombat?: CombatSummary;
}

/**
 * #1422: a Reflexive Trigger waiting for its "If this kills it" condition: the
 * Cleanup must kill `unit` with the kill attributed to `damage` (388.2, 388.3,
 * 429.5.c). A death replaced (Sett - The Boss, Unlicensed Armory, Guardian
 * Angel) never meets the condition.
 */
export interface PendingKillTrigger {
  readonly controller: Seat;
  readonly sourceId: CardInstanceId;
  readonly defId: string | null;
  readonly unit: CardInstanceId;
  readonly damage: DamageInfo;
  readonly reflexive: ReflexiveTriggerData;
  /** "Do this N times" (388.1.a): copies of the trigger created when the condition is met. */
  readonly times?: number;
}

/**
 * A triggered ability that triggered (383.3) and waits in
 * `GameState.pendingTriggers` to be put on the chain as a Pending item.
 */
export interface PendingTrigger {
  /** Unique in the match (`tr<n>`, from `nextInstance`); the option of `orderItems`. */
  readonly id: string;
  /** Who controls the ability: its source's controller when it triggered (383.3.d). */
  readonly controller: Seat;
  /** The ability's source, by its id when it triggered (or, for a Play Effect, on the board). */
  readonly sourceId: CardInstanceId;
  /** The source's definition, which still names the ability if the source left. */
  readonly defId: string;
  readonly abilityId: string;
  /**
   * #748: the printed rules line (0-based in the catalogue `rulesText`) the
   * triggered ability comes from, when it is known.
   */
  readonly printedLine?: number;
  /**
   * The ability itself, when the definition does not hold it: one derived
   * from a keyword (Deathknell, Vision, Temporary; `derivedAbilities`), which
   * may have been granted and gone with the source. It travels to the chain
   * item's payload, and the item is read from it.
   */
  readonly ability?: TriggeredAbility;
  /**
   * 383.4.a: a Play Effect ("when you play me") waits until the item of the
   * card being played is Finalized, and then names the card where it went.
   */
  readonly afterItem?: ChainItemId;
  /**
   * What the play of the card bound that its Play Effects read: the objects a
   * [Show Off] picked (`showedOff`, 832.1.c.1) and the objects paid for its
   * additional costs (356.2).
   */
  readonly bindings?: Readonly<Record<string, BoundValue>>;
  /** The printed additional costs the play paid (`paidAdditional`, 356.2). */
  readonly paidAdditional?: readonly string[];
  /** A Delayed Trigger (391.2): what it runs, since no printed ability names it. */
  readonly delayed?: DelayedTriggerData;
  /** A Reflexive Trigger (389.1): what it runs, since no printed ability names it. */
  readonly reflexive?: ReflexiveTriggerData;
  /** The source's Location when it triggered, for a source that already left the board (383.2.c.3). */
  readonly sourceLocation?: Location;
  /** The origin and destination of a `unitMoved` event that triggered this ability. */
  readonly eventFrom?: Location;
  readonly eventTo?: Location;
  /** The player the triggering event is about ("they draw 1"): the chooser of a `targeted` event. */
  readonly eventPlayer?: Seat;
  /** The battlefield the triggering event names (a Score, a Combat, a Showdown). */
  readonly eventBattlefield?: CardInstanceId;
  /** 811.1.d.3: a Play Effect of a permanent played from face down, to this battlefield. */
  readonly hiddenAt?: CardInstanceId;
  /** Where the triggering card was played from, kept when the effect reads `playOrigin`. */
  readonly eventOrigin?: PlayOrigin;
}

/* ---------------------------------------------------------------- */
/*  Events                                                          */
/* ---------------------------------------------------------------- */

export type RuneAbility = "exhaust" | "recycle";

/** What one target was when a spell or ability chose it (124). */
export interface TargetedSnapshot {
  readonly target: CardInstanceId;
  /** The target's definition, omitted while it is in a hidden zone (107.3.f, 108.4.e). */
  readonly defId?: string;
  readonly owner: Seat;
  readonly controller: Seat;
}

export type GameEvent =
  /** 317.3, 302: a turn began; `startGame` begins turn 1. */
  | {
      readonly kind: "turnStarted";
      readonly number: number;
      readonly turnPlayer: Seat;
      /** 735: the turn is an Additional Turn. Absent for a regular turn. */
      readonly extra?: true;
    }
  /** A phase of the turn began (314–317). */
  | { readonly kind: "phaseStarted"; readonly turn: number; readonly phase: GamePhase }
  /** A step of the Beginning or Ending Phase began (315.2, 317). */
  | { readonly kind: "stepStarted"; readonly phase: GamePhase; readonly step: TurnStep }
  | {
      /**
       * 432: `seat` burned out: its trash (`recycled` cards) went back to its
       * Main Deck in random order and `pointTo` gained 1 point.
       */
      readonly kind: "burnOut";
      readonly seat: Seat;
      readonly recycled: number;
      readonly pointTo: Seat;
    }
  | {
      readonly kind: "gameEnded";
      readonly winner: Seat;
      readonly reason: GameEndReason;
    }
  | {
      /** A rune's Add ability resolved (164.2, 430): what it added to the pool. */
      readonly kind: "runeActivated";
      readonly seat: Seat;
      /** The rune's id before the ability (a recycled rune gets a new id, 124). */
      readonly rune: CardInstanceId;
      readonly ability: RuneAbility;
      readonly added:
        { readonly energy: number } | { readonly power: Domain; readonly amount: number };
    }
  | {
      /**
       * 354: `seat` put a card on the chain to play it. `card` is its id on
       * the chain (a new object, 124) and `item` its Chain Item.
       */
      readonly kind: "cardPlayed";
      readonly seat: Seat;
      readonly card: CardInstanceId;
      readonly defId: string;
      readonly item: ChainItemId;
      /** Set when it was played from the Trash or the Banishment (`ChainItem.playedVia`). */
      readonly playedVia?: PlayedVia;
      /** Where the card was played from (355.9.a, 811.1); absent for a token. */
      readonly origin?: PlayOrigin;
    }
  | {
      /**
       * 420.4.a: the act of playing `card` was completed by its resolution. This is
       * the event the triggered abilities on a card being played see, emitted only
       * after the card resolved (never for a Countered card, 420.4.a.1/426.1.b).
       * Engine-internal: the triggers are queued at that moment; the event is not
       * part of the public event stream.
       */
      readonly kind: "cardResolved";
      readonly seat: Seat;
      /** The card's id where it is once its resolution ended (a new object, 124). */
      readonly card: CardInstanceId;
      /** The definition it had when played (a token may become a copy, 124). */
      readonly defId: string;
      readonly item: ChainItemId;
      /** Set when it was played from the Trash or the Banishment (`ChainItem.playedVia`). */
      readonly playedVia?: PlayedVia;
      /** Where the card was played from (355.9.a, 811.1); absent for a token. */
      readonly origin?: PlayOrigin;
    }
  | {
      /** The public Board object made when a played permanent resolves (124). */
      readonly kind: "playedCardEntered";
      readonly source: CardInstanceId;
      readonly card: CardInstanceId;
      readonly seat: Seat;
    }
  | {
      /**
       * 377.2.a: `seat` used the activated ability `abilityId` of `source`
       * (its definition `defId`). Emitted when the ability resolves, which is
       * when "using" it fulfils a trigger condition.
       */
      readonly kind: "abilityActivated";
      readonly seat: Seat;
      readonly source: CardInstanceId | null;
      readonly defId: string;
      readonly abilityId: string;
      /** Its Energy cost: the chosen Base Cost's Energy (204.1.b). */
      readonly energyCost?: number;
      /** Its Chain Item; null for an Add activated outside the chain (`payWith`, 430.2). */
      readonly item: ChainItemId | null;
    }
  /**
   * An Equipment was attached to a unit (Equip, Quick-Draw, Weaponmaster, an
   * attach step): `card` is the attached gear, `unit` the unit it is attached
   * to, `seat` that unit's controller. Public.
   */
  | {
      readonly kind: "attached";
      readonly card: CardInstanceId;
      readonly unit: CardInstanceId;
      readonly seat: Seat;
    }
  /**
   * 409: `seat` drew `cards` (their ids in its hand) in its Draw Phase
   * (316.1) or instead of a denied Final Point (473.1.b.1). The ids are
   * private to `seat` (108.7.c), the count public (108.7.e): a client must
   * get this event projected (only the count for the opponent). The opening
   * hand and mulligan draws have no `cardsDrawn` (`mulligan` gives the count).
   */
  | { readonly kind: "cardsDrawn"; readonly seat: Seat; readonly cards: readonly CardInstanceId[] }
  /** `seat` locked in a battlefield; which one stays secret until both chose (487.4). Public. */
  | { readonly kind: "battlefieldChosen"; readonly seat: Seat }
  /** Both picks are revealed: each seat's battlefield card entered play (487.5). Public. */
  | {
      readonly kind: "battlefieldsRevealed";
      readonly battlefields: readonly { readonly seat: Seat; readonly card: CardInstanceId }[];
    }
  /** The fair method of 115 picked `winner` to choose the turn order. Public. */
  | {
      readonly kind: "coinToss";
      readonly winner: Seat;
      /** Series (#1487): no toss, `winner` lost the previous game. */
      readonly previousLoser?: true;
    }
  /** `seat` (the coin toss winner) chose to go `order`; `firstPlayer` takes turn 1 (115). */
  | {
      readonly kind: "turnOrderChosen";
      readonly seat: Seat;
      readonly order: "first" | "second";
      readonly firstPlayer: Seat;
    }
  /**
   * #1030: `seat` locked in its mulligan choice; what it chose stays hidden
   * until both seats lock in. Public.
   */
  | { readonly kind: "mulliganChosen"; readonly seat: Seat }
  /**
   * 117: both choices resolved together (when the second seat locked in or
   * timed out): `seat` set aside `count` cards, drew as many and recycled them.
   * Emitted for both seats once neither choice can leak. Public.
   */
  | { readonly kind: "mulligan"; readonly seat: Seat; readonly count: number }
  /** A Task asked `seat` for a decision of kind `decision` (412). */
  | {
      readonly kind: "decisionRequested";
      readonly id: DecisionId;
      readonly seat: Seat;
      readonly decision: string;
    }
  /** #768: an optional effect with nothing valid to choose was skipped, without asking `seat`. */
  | { readonly kind: "optionalSkipped"; readonly seat: Seat; readonly source?: CardInstanceId }
  /** `seat` answered decision `id`; its Task goes on. */
  | {
      readonly kind: "decided";
      readonly id: DecisionId;
      readonly seat: Seat;
      readonly decision: string;
      /** A `yesNo` (public): whether the optional effect was used (#762). */
      readonly answer?: boolean;
    }
  /**
   * 355.7, 383.4.b: `seat` chose `targets` for chain item `item` (a spell or
   * ability; `source` is its card or the ability's source). Targeting Effects
   * trigger on it. Public.
   */
  | {
      readonly kind: "targeted";
      readonly seat: Seat;
      readonly item: ChainItemId;
      readonly source: CardInstanceId | null;
      /** Whether the item is a spell or an ability ("with a spell"). */
      readonly sourceType: "spell" | "ability";
      readonly targets: readonly CardInstanceId[];
      /** What each target was when chosen (383.2.c.3 look-back, 124 new objects). */
      readonly snapshot?: readonly TargetedSnapshot[];
      /** The definition of the spell or the ability's source, when known. */
      readonly sourceDefId?: string;
    }
  /**
   * 426: chain item `item` of `seat` (a spell, `itemKind: "card"`, or an
   * ability; `source` is its card or the ability's source) was Countered by
   * an effect `by` controls. It did nothing and left the chain; a card went
   * to its owner's Trash as a new object (426.1.a.1, 124), or to the Banishment
   * if it was played through Flow (829.1.b.1). Public.
   */
  | {
      readonly kind: "countered";
      readonly seat: Seat;
      readonly item: ChainItemId;
      readonly itemKind: "card" | "ability";
      readonly source: CardInstanceId | null;
      readonly by: Seat;
    }
  /**
   * 403.4: a Pending triggered ability left the chain without being
   * Finalized, for want of legal targets. Not a counter (403.4.a).
   */
  | {
      readonly kind: "chainItemRemoved";
      readonly seat: Seat;
      readonly item: ChainItemId;
      readonly reason: "noLegalTargets";
    }
  | {
      /** A Cleanup ran (318–324); emitted before the events of its steps. */
      readonly kind: "cleanup";
      readonly special: SpecialCleanup | null;
      readonly reasons: readonly CleanupReason[];
    }
  | {
      readonly kind: "tokenCeasedToExist";
      readonly card: CardInstanceId;
      readonly defId: string;
      readonly seat: Seat;
    }
  | {
      /**
       * A unit was killed (429): by an instruction or by lethal damage in the
       * Cleanup (323.4), and put in its owner's Trash, where it is a new
       * object (124).
       */
      readonly kind: "unitKilled";
      /** The unit's id on the board. */
      readonly unit: CardInstanceId;
      readonly owner: Seat;
      /** Its new id in the Trash. */
      readonly trashId: CardInstanceId;
      readonly cause: KillCause;
      /**
       * What the kill is attributed to (429.5.c): the spell or ability of an
       * instruction, the source of the last damage for a lethal kill; null
       * when nothing is known.
       */
      readonly attributedTo: CardInstanceId | null;
      /**
       * Every object the kill is attributed to, when more than one (429.5:
       * one or more; 429.5.c.2: all the sources of the Combat Damage);
       * `attributedTo` is the first. Absent otherwise.
       */
      readonly attributedToAll?: readonly CardInstanceId[];
      /** The player who controlled the spell or ability that killed it, when known. */
      readonly attributedBy?: Seat;
      /** Whether the killing source was a spell or an ability, when known. */
      readonly attributedSourceType?: "spell" | "ability";
      /**
       * Only for a token, which ceases to exist as it arrives in the Trash
       * (186.1): what it was on the board right before it died, so a trigger
       * that looks back (383.2.c.3) can read it even when it was created in
       * the same resolution and no earlier state ever held it.
       */
      readonly lookBack?: { readonly card: CardInstance; readonly where: BoardPlace };
    }
  /** Cleanup step 4 (323.5): `seat` lost control of `battlefield`. */
  | {
      readonly kind: "battlefieldControlLost";
      readonly battlefield: CardInstanceId;
      readonly seat: Seat;
    }
  /**
   * A permanent was recalled to `seat`'s Base (not a Move, 460): by Cleanup
   * step 5 (323.6) or instead of a Move it could not make (449.2.c).
   */
  | { readonly kind: "recalled"; readonly card: CardInstanceId; readonly seat: Seat }
  | {
      /**
       * 811.1, 422: `seat` hid a card from its hand or Champion Zone at
       * `battlefield`. Neither the card nor its facedown id is given (107.3.f).
       */
      readonly kind: "cardHidden";
      readonly seat: Seat;
      readonly battlefield: CardInstanceId;
    }
  | {
      /**
       * Cleanup step 5a (323.6.a): a Hidden card left `battlefield` for its
       * owner's Trash. Its facedown id is not given (it was private, 107.3.f).
       */
      readonly kind: "hiddenRemoved";
      readonly battlefield: CardInstanceId;
      readonly owner: Seat;
      readonly trashId: CardInstanceId;
    }
  /** A player gained points (194.1, 473.1, 432). */
  | { readonly kind: "pointsGained"; readonly seat: Seat; readonly amount: number }
  /** A player lost points; never below 0 (194.4.a). */
  | { readonly kind: "pointsLost"; readonly seat: Seat; readonly amount: number }
  | {
      /** 469–472: `seat` Scored `battlefield` by Conquering or Holding it. */
      readonly kind: "scored";
      readonly seat: Seat;
      readonly battlefield: CardInstanceId;
      readonly method: "conquer" | "hold";
    }
  | {
      /**
       * 473.1.b.1: a Conquer would have given `seat` its Final Point without
       * having Scored every battlefield this turn; it draws a card instead.
       */
      readonly kind: "finalPointDenied";
      readonly seat: Seat;
      readonly battlefield: CardInstanceId;
    }
  /** 190.4, 468.5: `seat` established control of `battlefield`. */
  | {
      readonly kind: "controlEstablished";
      readonly battlefield: CardInstanceId;
      readonly seat: Seat;
    }
  /** 323.7: a Showdown was Staged at `battlefield`. */
  | { readonly kind: "showdownStaged"; readonly battlefield: CardInstanceId }
  /** 323.11, 344–345: a Showdown started; `focus` gains Focus. */
  | {
      readonly kind: "showdownStarted";
      readonly battlefield: CardInstanceId;
      readonly focus: Seat;
    }
  /** 346–347: Focus passed from one player to the other. */
  | {
      readonly kind: "focusPassed";
      readonly battlefield: CardInstanceId;
      readonly from: Seat;
      readonly to: Seat;
    }
  /** 347.2.a, 348: the Showdown at `battlefield` ended. */
  | {
      readonly kind: "showdownEnded";
      readonly battlefield: CardInstanceId;
      /** Quem passou Focus por último e fechou o Showdown (esse pass não emite `focusPassed`). */
      readonly passedBy?: Seat;
    }
  /** 323.8: a Combat was Staged at `battlefield`. */
  | { readonly kind: "combatStaged"; readonly battlefield: CardInstanceId }
  /** 323.12–323.13, 462, 466.2: a Combat started at `battlefield`. */
  | {
      readonly kind: "combatStarted";
      readonly battlefield: CardInstanceId;
      readonly attacker: Seat;
      readonly defender: Seat;
    }
  | {
      /**
       * 323.2.a, 466.2.c.3.a: a unit gained a designation after the Combat opened (it
       * arrived at the battlefield or changed controller). The units there when it opens
       * are covered by `combatStarted`. An Attack or Defend Trigger names both.
       */
      readonly kind: "unitDesignated";
      readonly battlefield: CardInstanceId;
      readonly unit: CardInstanceId;
      readonly role: CombatDesignation;
      /** The unit's controller. */
      readonly seat: Seat;
    }
  | {
      /** 467.2.c: `seat` assigned its Combat Damage among the opposing units. */
      readonly kind: "combatDamageAssigned";
      readonly battlefield: CardInstanceId;
      readonly seat: Seat;
      readonly assignments: readonly {
        readonly unit: CardInstanceId;
        readonly amount: number;
        /** 468: damage assigned beyond lethal (`lethalRemaining`). */
        readonly excess: number;
      }[];
      /** Total excess damage assigned by this assignment (468). */
      readonly excessDamage: number;
    }
  | {
      /** 438.3: `amount` of the damage to `target` was prevented (a Prevent used its value). */
      readonly kind: "damagePrevented";
      readonly target: CardInstanceId;
      readonly amount: number;
      readonly source: CardInstanceId | null;
      readonly responsible: Seat;
      readonly combat: boolean;
    }
  | {
      /** Damage dealt to `target` (142.4, 418); `source` is null when none applies. */
      readonly kind: "damageDealt";
      readonly target: CardInstanceId;
      readonly amount: number;
      readonly source: CardInstanceId | null;
      /** Every source, when more than one may apply (Combat, 418.6.c.1); `source` is the first. */
      readonly sources?: readonly CardInstanceId[];
      readonly responsible: Seat;
      readonly combat: boolean;
    }
  /** Units were healed: their damage went to 0 (317.2.b, 468.1.a.1). */
  | { readonly kind: "unitsHealed"; readonly units: readonly CardInstanceId[] }
  /** 468.7: the Combat at `battlefield` ended, with its result (468.3). */
  | {
      readonly kind: "combatEnded";
      readonly battlefield: CardInstanceId;
      readonly result: CombatResult;
      /** 468: excess damage each player assigned in this Combat, when any. */
      readonly excessDamage?: Readonly<Record<Seat, number>>;
    }
  /** A unit Moved between Locations (197–200); `by` is who caused the Move. */
  | {
      readonly kind: "unitMoved";
      readonly unit: CardInstanceId;
      readonly from: Location;
      readonly to: Location;
      readonly by: Seat;
    }
  /** 191: control of a permanent changed. */
  | {
      readonly kind: "controllerChanged";
      readonly card: CardInstanceId;
      readonly from: Seat;
      readonly to: Seat;
    }
  /** 415: `by`'s effect exhausted `card` (it was ready). */
  | {
      readonly kind: "exhausted";
      readonly card: CardInstanceId;
      readonly by: Seat;
      /** Synthesized from a status transition that already happened (no counter recording). */
      readonly implicit?: true;
    }
  /** 416: `by`'s effect readied `card` (it was exhausted). */
  | { readonly kind: "readied"; readonly card: CardInstanceId; readonly by: Seat }
  /** 424: `by`'s effect stunned `unit` (it was not stunned, 424.1.a.1). */
  | { readonly kind: "becameEmpowered"; readonly card: CardInstanceId; readonly by: Seat }
  | { readonly kind: "stunned"; readonly unit: CardInstanceId; readonly by: Seat }
  /**
   * A unit's Might changed between two steps (`from` → `to`); used by threshold
   * triggers ("When my Might becomes 10 or more"). Synthesized by the engine
   * when matching triggers; not stored in the log.
   */
  | {
      readonly kind: "mightChanged";
      readonly unit: CardInstanceId;
      readonly from: number;
      readonly to: number;
    }
  /**
   * `seat`'s effect from `source` gave `unit` `amount` Might for `duration`
   * (a `giveMight` step, #616); the line the log explains the effect with.
   */
  | {
      readonly kind: "mightGiven";
      readonly seat: Seat;
      readonly source: CardInstanceId;
      readonly unit: CardInstanceId;
      readonly amount: number;
      readonly duration: string;
    }
  /**
   * 708, 710: a unit's effective Might went from below 5 to 5 or more
   * (`from` < 5 <= `to`). Synthesized by the engine like `mightChanged`.
   */
  | {
      readonly kind: "becameMighty";
      readonly unit: CardInstanceId;
      readonly from: number;
      readonly to: number;
    }
  /**
   * 741–749: counters of type `counter` were placed on `card` (`added` > 0) or
   * left it (`added` < 0); `spent` when they were spent (745). A Buff is the
   * `buff` counter (427, 701).
   */
  | {
      readonly kind: "countersChanged";
      readonly card: CardInstanceId;
      readonly counter: string;
      readonly added: number;
      readonly spent: boolean;
      readonly by: Seat;
    }
  /** 730: `seat` gained (`amount` > 0) or spent (`amount` < 0) XP. */
  | { readonly kind: "xpChanged"; readonly seat: Seat; readonly amount: number }
  /** 431: `seat` channeled `runes` (their new ids) from its Rune Deck. */
  | {
      readonly kind: "runesChanneled";
      readonly seat: Seat;
      readonly runes: readonly CardInstanceId[];
    }
  /** 414: `seat` drew `cards` (their ids in hand). */
  | { readonly kind: "drew"; readonly seat: Seat; readonly cards: readonly CardInstanceId[] }
  /** 423: `seat` discarded `cards` (their new ids in the trash), chosen or at random. */
  | {
      readonly kind: "discarded";
      readonly seat: Seat;
      readonly cards: readonly CardInstanceId[];
      readonly random: boolean;
    }
  /** 417: `count` cards of `seat` went to the bottom of their decks (ids hidden there). */
  | {
      readonly kind: "recycled";
      readonly seat: Seat;
      readonly count: number;
      /** How many of them are Runes, which go to the Rune Deck and aren't cards. */
      readonly runes?: number;
    }
  /** 428: `card` went to its owner's Banishment as `banishedId` (124); `by` caused it. */
  | {
      readonly kind: "banished";
      readonly card: CardInstanceId;
      readonly owner: Seat;
      readonly banishedId: CardInstanceId;
      /** The player whose effect or cost caused the Banishment. */
      readonly by: Seat;
    }
  /** `card` returned to its owner's hand as `handId` (124). */
  | {
      readonly kind: "returnedToHand";
      readonly card: CardInstanceId;
      readonly owner: Seat;
      readonly handId: CardInstanceId;
    }
  /** 425: `seat` revealed `cards` to every player. */
  | {
      readonly kind: "revealed";
      readonly seat: Seat;
      readonly cards: readonly CardInstanceId[];
      readonly defIds: readonly string[];
    }
  /** `seat` looked at the top `count` cards of `owner`'s Main Deck (`cards`, private to the looker). */
  | {
      readonly kind: "looked";
      readonly seat: Seat;
      readonly owner: Seat;
      readonly count: number;
      readonly cards: readonly CardInstanceId[];
    }
  /** 437: `seat` predicted `count` cards and recycled `recycled` of them. */
  | {
      readonly kind: "predicted";
      readonly seat: Seat;
      readonly count: number;
      readonly recycled: number;
    }
  /** 441: `seat` burned `cards` from the top of their Main Deck (their ids when they hit the trash). */
  | { readonly kind: "burned"; readonly seat: Seat; readonly cards: readonly CardInstanceId[] }
  /**
   * A permanent left the board (killed, returned, banished, recycled...): `card`
   * is its id on the board before it left (124), read from the state before the event.
   */
  | { readonly kind: "leftBoard"; readonly card: CardInstanceId; readonly owner: Seat };

/** Whether `id` is a gear currently made a unit by a `unitGear` effect (Orianna). */
export function isUnitGear(state: GameState, id: CardInstanceId): boolean {
  return state.effects.some((effect) => effect.target === id && effect.op.kind === "unitGear");
}

/**
 * Whether `def` is a printed Unit-Gear (#1176): a Gear with printed Might
 * (Patched Porobot). It is both Gear and Unit; on the board it carries the
 * same `unitGear` effect as a Gear turned into one by Orianna/Upgrade!!!.
 */
export function isPrintedUnitGear(def: CardDefinition | undefined): boolean {
  return def?.unitGear === true;
}

/** Whether `id` counts as a unit: a Unit, a printed Unit-Gear, or a Gear made a unit. */
export function isUnitLike(
  state: GameState,
  def: CardDefinition | undefined,
  id: CardInstanceId,
): boolean {
  return def?.type === "unit" || isPrintedUnitGear(def) || isUnitGear(state, id);
}
