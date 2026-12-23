/**
 * A yes/no question about the game ("if you control 3 or more units", "while
 * I'm at a battlefield", "if it's your turn").
 */

import type { CardType, GamePhase, PlayOrigin } from "../types";
import type { AttributeOperand, BoundRef, ComparisonOp, NumberComparison } from "./amount";
import type { ObjectFilter } from "./filter";

/** A player relative to the source's controller. */
export type Whose = "you" | "opponent";

/** The turn-counter metrics a `firstTime` condition can read (E12). */
export const TURN_COUNTER_EVENTS = [
  "cardPlayed",
  "unitPlayed",
  "gearPlayed",
  "spellPlayed",
  "drawn",
  "targeted",
  "energySpent",
  "powerSpent",
  "discarded",
  "recycled",
  "banished",
  "xpGained",
  "moved",
  "combatStarted",
  "combatEnded",
  "unitDied",
  "gearDied",
  "tokenDied",
  "cardHidden",
] as const;
export type TurnCounterEvent = (typeof TURN_COUNTER_EVENTS)[number];

/** What a `chosenCount` reads about the chosen targets. */
export interface ChosenCountTarget {
  readonly type?: CardType | readonly CardType[];
  readonly controller?: "friendly" | "enemy";
}

/** Which source kind a `chosenCount` reads: a spell, a unit ability, or both. */
export type ChosenCountSource = "spell" | "unitAbility" | "spellOrUnitAbility";

/** A player a step acts for: relative to the controller, the owner or controller of a bound object, or the event's player. */
export type PlayerExpr =
  | Whose
  | { readonly ownerOf: BoundRef }
  | { readonly controllerOf: BoundRef }
  | { readonly boundPlayer: BoundRef }
  | "eventPlayer";

/**
 * Who makes a choice: any relative player expression, or `"each"` so every
 * seat chooses in turn (in the explicit order `order`).
 */
export type ChooserExpr = PlayerExpr | "each";

/**
 * The order players act when an effect makes each of them choose or act:
 * the Turn Player first (default), the effect's actor first, or the actor's
 * opponent first ("Starting with the next player").
 */
export type SeatOrder = "turnPlayer" | "actor" | "opponent";

export type Condition =
  | { readonly kind: "all"; readonly conditions: readonly Condition[] }
  | { readonly kind: "any"; readonly conditions: readonly Condition[] }
  | { readonly kind: "not"; readonly condition: Condition }
  /** How many objects match `filter`. */
  | { readonly kind: "count"; readonly filter: ObjectFilter; readonly compare: NumberComparison }
  /**
   * How many objects matching `filter` are at the Location of the bound object
   * ("only unit you control there"), or at the source's Location when
   * `atLocationOf` is absent ("exactly one other unit here").
   */
  | {
      readonly kind: "countAtLocation";
      readonly filter: ObjectFilter;
      readonly compare: NumberComparison;
      readonly atLocationOf?: BoundRef;
    }
  /**
   * Some battlefield controlled by `whose` ("you control a battlefield with
   * exactly two units there") has a number of units matching `filter` there
   * satisfying `compare`. Unlike `countAtLocation`, it asks whether any
   * controlled battlefield qualifies, not the count at one Location.
   */
  | {
      readonly kind: "battlefieldWithUnits";
      readonly whose: Whose;
      readonly filter: ObjectFilter;
      readonly compare: NumberComparison;
    }
  /** The total Might of the units matching `filter`, read through the layers. */
  | { readonly kind: "sumMight"; readonly filter: ObjectFilter; readonly compare: NumberComparison }
  /** Compares the size of two object sets ("fewer runes than an opponent"). */
  | {
      readonly kind: "countCompare";
      readonly left: ObjectFilter;
      readonly right: ObjectFilter;
      readonly op: ComparisonOp;
    }
  /** The source itself matches `filter` ("while I'm at a battlefield"). */
  | { readonly kind: "source"; readonly filter: ObjectFilter }
  /** A Showdown is ongoing (308). */
  | { readonly kind: "showdown" }
  /** A Showdown is ongoing and `whose` units began it as [United]: 2+ of them at its battlefield. */
  | { readonly kind: "united"; readonly whose: Whose }
  /** A Combat is ongoing (461). */
  | { readonly kind: "combat" }
  | { readonly kind: "turn"; readonly whose: "yours" | "opponents" }
  /** The event's player ("they") is on their Nth turn (`turnsStarted`). */
  | { readonly kind: "eventPlayerTurn"; readonly compare: NumberComparison }
  /** A player has started how many turns (`turnsStarted`), relative to the source's controller. */
  | { readonly kind: "turnsStarted"; readonly whose: Whose; readonly compare: NumberComparison }
  /** The kind of source a replaceable event comes from ("enemy spells and abilities"). */
  | { readonly kind: "eventSourceType"; readonly sourceType: "spell" | "ability" }
  /** The player responsible for a replaceable event (the spell/ability's controller). */
  | { readonly kind: "eventBy"; readonly whose: Whose }
  /** The numeric amount of a replaceable event ("would give -Might"). */
  | { readonly kind: "eventAmount"; readonly compare: NumberComparison }
  /** Whether the spell or ability that would cause the event chose its subject. */
  | { readonly kind: "eventChooses"; readonly value: boolean }
  /** The event happens to the relative player ("if you would reveal…"). */
  | { readonly kind: "eventPlayerIs"; readonly player: Whose }
  /** The bound object has less Might than the source ("if it has less Might than me"). */
  | { readonly kind: "boundMightBelowSource"; readonly bound: string }
  /**
   * "If it's your Beginning Phase" (315): the turn is in `phase` and, when
   * `whose` is given, the phase belongs to that player's turn (740.1).
   */
  | { readonly kind: "phase"; readonly phase: GamePhase; readonly whose?: Whose }
  /** Cards in a player's hand, relative to the source's controller. */
  | {
      readonly kind: "handSize";
      readonly whose: Whose;
      readonly compare: NumberComparison;
      /** "…other cards in your hand" after drawing: do not count the cards the event drew. */
      readonly excludingEvent?: true;
    }
  /** A player's points (194). */
  | { readonly kind: "points"; readonly whose: Whose; readonly compare: NumberComparison }
  /** "If your Rune Deck is empty": no runes left to channel. */
  | { readonly kind: "runeDeckEmpty"; readonly whose: Whose }
  /** "A player's score is within `distance` points of the Victory Score" (194–196). */
  | {
      readonly kind: "withinVictoryScore";
      readonly whose: Whose;
      readonly distance: number;
    }
  /**
   * "If you have played another card this turn" (Legion, 812.1.b.1): a card
   * other than the source was Finalized by you this turn (812.1.c).
   */
  | { readonly kind: "youPlayedAnotherCardThisTurn" }
  | { readonly kind: "sourceEmpowered" }
  /** "If it's [Empowered]" (828): a bound object is Empowered. */
  | { readonly kind: "boundEmpowered"; readonly bound: string }
  /** "If it's buffed" (701): a bound object has a Buff counter (427). */
  | { readonly kind: "boundBuffed"; readonly bound: string }
  /** "While I'm Empowered N times" (828): how many times the source (or a named object) is Empowered. */
  | {
      readonly kind: "empowerTimes";
      readonly of?: import("./amount").ObjectValueRef;
      readonly compare: NumberComparison;
    }
  /** "While I'm buffed" (701): the source has a Buff counter (427). */
  | { readonly kind: "sourceBuffed" }
  /**
   * "If this was attached to me this turn" (Brutalizer): o Equipment cujo Effect Text
   * roda (`linkSource`) foi anexado neste turno.
   */
  | { readonly kind: "attachedThisTurn" }
  /**
   * "If I haven't been dealt damage this turn": the source (or `of`) has been
   * dealt damage this turn, even if healed since (418, 419).
   */
  | {
      readonly kind: "hasBeenDealtDamageThisTurn";
      readonly of?: import("./amount").ObjectValueRef;
    }
  /**
   * "If an enemy unit has died this turn": a unit controlled by `whose` died
   * this turn (429), counted from the start of the turn.
   */
  | {
      readonly kind: "unitDiedThisTurn";
      readonly whose: Whose;
      /**
       * "…during your Beginning Phase": restrict to deaths during that
       * player's own Beginning Phase this turn.
       */
      readonly during?: "beginningPhase";
    }
  /**
   * "…attacks a battlefield you control": the controller of the battlefield
   * the triggering event names (a Combat, a Score) is `whose`.
   */
  | { readonly kind: "controlEventBattlefield"; readonly whose: Whose }
  /** `whose` controls the battlefield the source is at ("if you control this battlefield"). */
  | { readonly kind: "controlSourceBattlefield"; readonly whose: Whose }
  /** `whose` played a unit or gear to a battlefield this turn (still there, not moved). */
  | { readonly kind: "playedToBattlefieldThisTurn"; readonly whose: Whose }
  /** The source's controller is the attacker of the Combat the event names (a `combatTie`). */
  | { readonly kind: "attacker" }
  | { readonly kind: "xp"; readonly whose: Whose; readonly compare: NumberComparison }
  /** A previous step bound `name` to something non-empty / non-zero. */
  | { readonly kind: "bound"; readonly bound: string }
  /** A previous step bound `name` to exactly `value` (a chosen option, a number). */
  | { readonly kind: "boundIs"; readonly bound: string; readonly value: string | number }
  /**
   * Compares an object attribute with a number or another object's attribute
   * ("my Might is greater than the bound unit's", "cost vs bound").
   */
  | {
      readonly kind: "attributeCompare";
      readonly left: AttributeOperand;
      readonly op: ComparisonOp;
      readonly right: AttributeOperand;
    }
  /**
   * "If this kills it" (#148, #1422): the `deal` that wrote `bound` in its
   * `bindLethal` dealt lethal damage (142.4.b) to some unit. As the condition
   * of a Reflexive Trigger (388.2, 388.3), it is resolved in the Cleanup that
   * kills the unit or replaced its death (370.1.a.1, 429.5.c).
   */
  | { readonly kind: "dealtLethal"; readonly bound: string }
  /**
   * "If you paid the additional cost" (356.2): the play paid the additional
   * cost `id`, or any of them when `id` is absent.
   */
  | { readonly kind: "paidAdditional"; readonly id?: string }
  /**
   * How many times the source itself Moved this turn ("the third time I move
   * in a turn"); 0 for a source that is not a card.
   */
  | { readonly kind: "movedTimesThisTurn"; readonly compare: NumberComparison }
  /**
   * 468.3: the Combat Result of the triggering combat, relative to the
   * ability's controller ("when you win a combat").
   */
  | { readonly kind: "combatResult"; readonly result: "win" | "lose" | "noResult" }
  /**
   * 468: how much excess Combat Damage `whose` assigned in the triggering
   * Combat (or the ongoing one) ("if you assigned 5 or more excess damage").
   */
  | {
      readonly kind: "excessDamageAssigned";
      readonly whose: Whose;
      readonly compare: NumberComparison;
    }
  /**
   * 355.9.a, 811: where the triggering card was played from, or the source's
   * play origin while it is on the chain ("if you played this from your hand").
   */
  | {
      readonly kind: "playOrigin";
      readonly origin: PlayOrigin;
      /** `true`: any origin other than `origin` ("anywhere other than your hand"). */
      readonly different?: true;
    }
  /** Cards `whose` played this turn, optionally by type or token status (E12). */
  | {
      readonly kind: "playedThisTurn";
      readonly whose: Whose;
      readonly type?: CardType;
      /** `false`: only non-token cards ("a non-token unit"); `true`: only tokens. */
      readonly token?: boolean;
      /** "an Equipment": only cards carrying this printed tag. */
      readonly tag?: string;
      readonly compare: NumberComparison;
    }
  /** How many times `whose` chose a matching target this turn (E12). */
  | {
      readonly kind: "chosenCount";
      readonly whose: Whose;
      readonly target?: ChosenCountTarget;
      readonly source?: ChosenCountSource;
      readonly compare: NumberComparison;
    }
  /** Resources `whose` spent this turn, optionally only to play spells (E12, 356). */
  | {
      readonly kind: "spentAtLeast";
      readonly whose: Whose;
      readonly resource?: "energy" | "power";
      readonly on?: "any" | "spell";
      readonly compare: NumberComparison;
    }
  /** Whether `event` happened for the first time this turn for `whose` (E12). */
  | {
      readonly kind: "firstTime";
      readonly event: TurnCounterEvent;
      readonly whose: Whose;
      readonly perTurn?: "turn" | "yourTurn";
    }
  /** How many times `event` happened this turn for `whose` (E12). */
  | {
      readonly kind: "turnCounter";
      readonly event: TurnCounterEvent;
      readonly whose: Whose;
      readonly perTurn?: "turn" | "yourTurn";
      readonly compare: NumberComparison;
    };
