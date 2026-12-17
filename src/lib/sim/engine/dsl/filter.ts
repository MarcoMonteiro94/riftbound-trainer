/**
 * Which game objects something refers to ("friendly units here", "an enemy
 * gear", "a unit with Might 3 or less"). Every field narrows; an empty filter
 * matches any object.
 */

import type { CardSupertype, CardType, Domain, PlayOrigin } from "../types";
import type {
  BoundComparison,
  BoundRef,
  ComparisonOp,
  NumberComparison,
  ObjectValueRef,
} from "./amount";
import type { Whose } from "./condition";
import type { KeywordId } from "./keyword";

/**
 * Where the object is, relative to the source: `here` is the source's location
 * (its battlefield or its controller's base), `hereBattlefield` the battlefield
 * at the source's location (nothing when the source is at a base), `battlefield`
 * any battlefield, `base` a base.
 */
export type FilterLocation = "here" | "hereBattlefield" | "battlefield" | "base";

/**
 * Where the object must be, when a script says so ("a unit in your trash",
 * "a card in your hand"). Without it, each type refers to its usual zone
 * (355.9.a): a unit, gear or rune on the board, a spell Finalized on the
 * chain, a legend in the Legend Zone, a battlefield in the Battlefield Zone.
 * `board` is a permanent at a Location (a Base or a battlefield).
 */
export const FILTER_ZONES = [
  "board",
  "hand",
  "trash",
  "banishment",
  "championZone",
  "facedown",
  "mainDeck",
  "sideLegends",
  "collection",
  "chain",
] as const;

export type FilterZone = (typeof FILTER_ZONES)[number];

/**
 * A battlefield status effects may read (170.11): occupied, uncontrolled or
 * open. Contested is not one of them: effects cannot read it (190.3.d).
 */
export type BattlefieldStatus = "occupied" | "uncontrolled" | "open";

/** "Being chosen by an enemy spell" (355.7): the chooser, kind and domain of the source. */
export interface ChosenByFilter {
  /** Relative to the source's controller. */
  readonly controller?: "friendly" | "enemy";
  readonly sourceType?: "spell" | "ability";
  readonly domain?: Domain;
}

export interface ObjectFilter {
  readonly type?: CardType | "ability" | readonly (CardType | "ability")[];
  /** The printed supertype (135.2.b): "Champion", "Signature"… */
  readonly supertype?: CardSupertype;
  /** Relative to the source's controller (or the acting player). */
  readonly controller?: "friendly" | "enemy";
  /** Relative to the source's controller (or the acting player). */
  readonly owner?: "friendly" | "enemy";
  readonly location?: FilterLocation;
  /**
   * "At that battlefield": the object is at the battlefield the triggering
   * event names (a Score, a Combat, a Showdown), read by a trigger's condition
   * and effect steps (a legend has no "here"); without an event it matches nothing.
   */
  readonly atEventBattlefield?: true;
  /** At one of the battlefields a previous step bound ("all enemy units at that battlefield"). */
  readonly at?: BoundRef;
  /**
   * At the origin, destination or either Location of the triggering `unitMoved`
   * event ("a unit at a battlefield I moved to or from").
   */
  readonly atEventLocation?: "from" | "to" | "either";
  /**
   * Not at the origin/destination Location of the triggering `unitMoved` event
   * ("to a different battlefield"). A battlefield card matches when it is the
   * event Location itself; other objects by their Location.
   */
  readonly notAtEventLocation?: "from" | "to" | "either";
  /**
   * At the same Location (Base or battlefield) as an object a previous step
   * bound ("up to three units at the same location").
   */
  readonly atLocationOf?: BoundRef;
  readonly zone?: FilterZone;
  /** The card's exact printed name ("Shadow Clone"). */
  readonly name?: string;
  /** The card's definition id (`cardIdOf`). */
  readonly defId?: string;
  /** Every tag listed ("Poro", "Equipment"), printed or granted. */
  readonly tags?: readonly string[];
  /** "a unit with the named tag": its effective tags include the source's `namedTag`. */
  readonly namedTag?: boolean;
  /** "a card with the named name": its printed name equals the source's `namedCard`. */
  readonly namedCard?: boolean;
  /** A unit or card whose domains include this one ("a Calm unit"). */
  readonly domain?: Domain;
  /** "Within your Domains": every domain of the card is in the controller's Legend identity (colorless fits). */
  readonly withinDomains?: true;
  /** Whether the object Moved this turn (`unitMoved`, its `movesThisTurn`). */
  readonly movedThisTurn?: boolean;
  /** For battlefields only: the battlefield the source is at ("this battlefield"). */
  readonly atSourceBattlefield?: true;
  /** In a Combat (a designation of the ongoing Combat, 466.2.c). */
  readonly inCombat?: boolean;
  /** In the ongoing Combat with another designated unit matching this filter ("in combat with an enemy Fury unit"). */
  readonly inCombatWith?: ObjectFilter;
  /** Chosen as a target by a spell or ability matching this (355.7, "being chosen by an enemy Fury spell"). */
  readonly chosenBy?: ChosenByFilter;
  /** At the battlefield of the ongoing Showdown (343), Combat or not ("while I'm in a showdown"). */
  readonly inShowdown?: boolean;
  /** 466.2.c.3: designated Attacker in the ongoing Combat ("it's attacking"). */
  readonly attacking?: boolean;
  /** 466.2.c.3: the designation in the ongoing Combat ("an attacking unit", "a defending unit"). */
  readonly role?: "attacker" | "defender";
  /**
   * A unit with no other friendly unit at its Location ("defends alone"):
   * `false` requires at least one other friendly unit there.
   */
  readonly alone?: boolean;
  readonly keyword?: KeywordId;
  readonly might?: NumberComparison;
  /** "Less Might than the bound object" (Stare Down): compares effective Might (710). */
  readonly mightVsBound?: BoundComparison;
  /** "Less Might than the source": compares effective Might with the source object's (710). */
  readonly mightBelowSource?: true;
  /** 708: a unit with Might 5 or more (710 on the board, 711 its printed Might elsewhere). */
  readonly mighty?: boolean;
  /** 206: the card's printed Energy cost. */
  readonly cost?: NumberComparison;
  /** Same printed name as the source ("a card with my name"). */
  readonly sameName?: true;
  /** 206: the card's printed Power count (any domain). */
  readonly powerCost?: NumberComparison;
  /** "costs no more Energy than the object `bound`" (its printed Energy cost). */
  readonly costAtMostBound?: BoundRef;
  /** "costs less/more Energy than the bound object" (printed Energy cost, 206). */
  readonly costVsBound?: BoundComparison;
  /** "costs no more Energy than the Might of the source or a bound object" (Noxian Demolitionist). */
  readonly costAtMostMightOf?: ObjectValueRef;
  /** "costs less/more Energy than the Might of the source or a bound object". */
  readonly costVsMight?: {
    readonly op: ComparisonOp;
    readonly of?: ObjectValueRef;
    readonly offset?: number;
  };
  /** "costs no more Power than the object `bound`" (its printed Power count). */
  readonly powerCostAtMostBound?: BoundRef;
  /** "Energy cost less than the controller's points" (or the given player's). */
  readonly costBelowPoints?: Whose;
  readonly exhausted?: boolean;
  /** 424: Stunned (`false`: not Stunned). */
  readonly stunned?: boolean;
  /** 701: the unit has a Buff counter (`false`: none). */
  readonly buffed?: boolean;
  /** 828: whether the object is Empowered (`false`: not Empowered). */
  readonly empowered?: boolean;
  /** A unit with damage marked on it (`damaged: false`: none), 142.4. */
  readonly damaged?: boolean;
  /** 420.4.a: `true` only tokens, `false` cards (not tokens). */
  readonly token?: boolean;
  /** For battlefields only (170.11). */
  readonly battlefieldStatus?: BattlefieldStatus;
  /** For battlefields only: at least one unit is there (`false`: no units). */
  readonly occupied?: boolean;
  /** For battlefields only: at least one unit controlled by `friendly` or `enemy` is there. */
  readonly occupiedByUnits?: "friendly" | "enemy";
  /**
   * For battlefields only: the source (a unit) has greater effective Might
   * than the total Might of the units `friendly`/`enemy` controls there.
   */
  readonly totalMightBelowSource?: "friendly" | "enemy";
  /** Replacement only: the kind of Location a permanent enters when played ("played to a battlefield"). */
  readonly playedTo?: "base" | "battlefield";
  /** Attached to a unit (`true`) or detached (`false`), 718. */
  readonly attached?: boolean;
  /** Attached to the object(s) a bound ref names, or to the source itself ("Equipment attached to me"). */
  readonly attachedTo?: import("./amount").ObjectValueRef;
  /** Has the object(s) a ref names attached to it ("the unit this Equipment is attached to"). */
  readonly hasAttached?: import("./amount").ObjectValueRef;
  /** A unit with an Equipment attached (`false`: no Equipment attached). */
  readonly equipped?: boolean;
  /** Same controller as the object(s) `bound` names, read for the matched object. */
  readonly sameControllerAs?: BoundRef;
  /** For battlefields only: Conquered this turn by the filter's player (471.1). */
  readonly conqueredThisTurn?: boolean;
  /**
   * For a card on the chain: whether it was played from a player's hand
   * (`true`) or from anywhere else (`false`). Matches nothing outside the chain.
   */
  readonly playedFromHand?: boolean;
  /** For a card on the chain: the zone it was played from ("from your trash"). */
  readonly playedFrom?: PlayOrigin;
  /** Alias of `playedFrom` ("played from your hand", 811.1). */
  readonly playOrigin?: PlayOrigin;
  /** `true`: only the source itself; `false`: anything but the source ("other"). */
  readonly self?: boolean;
  /** 112: the deck's Chosen Champion (Hallowed Tomb). */
  readonly chosenChampion?: boolean;
  /** One of the objects a previous step bound. */
  readonly in?: BoundRef;
  /**
   * For a spell or ability on the chain: whether it has chosen at least one
   * target matching this filter ("an enemy spell that chooses a friendly unit").
   */
  readonly chosen?: ObjectFilter;
  /** For a spell or ability on the chain: the total Energy cost paid (356, 357). */
  readonly paidCost?: NumberComparison;
  /** For a spell or ability on the chain: the number of Power symbols paid. */
  readonly paidPowerCost?: NumberComparison;
  readonly not?: ObjectFilter;
  readonly anyOf?: readonly ObjectFilter[];
}
