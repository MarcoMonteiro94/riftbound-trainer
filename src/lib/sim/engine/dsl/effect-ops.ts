/**
 * Continuous-effect operations a script can ask for. The Might ops mirror the
 * ones of the layered `ContinuousEffect` (#24); the others are the ones Phase 3
 * adds. Kept in their own file so merging with #24 only touches this one.
 */

import type { CardType, GameEvent, PowerSymbol } from "../types";
import type { Ability } from "./ability";
import type { FixedAmount } from "./amount";
import type { CostExpr } from "./cost";
import type { FilterLocation, ObjectFilter } from "./filter";
import type { KeywordId, KeywordInstance } from "./keyword";

export type EffectOp =
  /** Layer 2 (479.2): the Base Might becomes `value` (fixed or a dynamic amount read now). */
  | { readonly kind: "setBaseMight"; readonly value: FixedAmount }
  /**
   * A gear becomes a unit gear with this Might until the effect ends (Orianna).
   * `copied` marks the snapshot a `copyTraits` adds so a copy of a unit gear
   * keeps being a unit gear with the model's Base Might.
   */
  | { readonly kind: "unitGear"; readonly might: number; readonly copied?: true }
  /** A legend borrowed from the side legends into the Legend Zone while the source is on the board (Neeko). */
  | { readonly kind: "borrowedLegend" }
  /**
   * Layer 4 (479.4). `min`/`max` limit the result ("+3, max 5"): the amount
   * shrinks so the Might ends at the limit, never past 0 (479.4.c). The amount
   * may be a dynamic expression read when the effect is created (spell) or on
   * every read (passive).
   */
  | {
      readonly kind: "modifyMight";
      readonly amount: FixedAmount;
      readonly min?: number;
      readonly max?: number;
    }
  /**
   * Layer 3. With `onlyIfMissing`, the object gets the keyword only if it does
   * not already have it (printed or granted by any other effect), so several
   * "have [Deflect] if they didn't already" sources never stack it (Spirit's
   * Refuge, 481.2, 809.2).
   */
  | {
      readonly kind: "grantKeyword";
      readonly keyword: KeywordInstance;
      readonly onlyIfMissing?: true;
    }
  | { readonly kind: "removeKeyword"; readonly keyword: KeywordInstance["id"] }
  /** Layer 2 (135.2, 479.2): the target gains (or loses) a tag. */
  | { readonly kind: "grantTag"; readonly tag: string }
  | { readonly kind: "removeTag"; readonly tag: string }
  /**
   * 479.3: the target card gains the given Ability (an activated or triggered
   * ability, granted by a passive such as a battlefield's).
   */
  | { readonly kind: "grantAbility"; readonly ability: Ability }
  /**
   * 479.3: the target card gains every activated ability of the cards matching
   * `from` ("I have all [E] abilities of all friendly legends, units, and
   * gear"). With `exhaust`, only abilities whose Base Cost has [E].
   */
  | {
      readonly kind: "grantActivatedAbilities";
      readonly from: ObjectFilter;
      readonly exhaust?: true;
    }
  /**
   * A change to the total cost of playing the object (356, `costs.ts`). Each
   * field is one modifier, applied in its step of 356:
   * - `replaceBase` (356.1.a, "for [Cost]") and `ignore` (356.1.b, "ignoring
   *   its cost / Energy cost / Power cost");
   * - `additional` (356.2): a mandatory or, when `optional`, chosen additional cost;
   * - `increase` (356.3) and `energy` > 0 / `power` (shorthand increases);
   * - `discount` (356.4, "cost [N] less") and `energy` < 0 (a shorthand
   *   discount of the total);
   * - `setTotal` (356.5, "ignoring any and all costs": `{}`).
   */
  | ({ readonly kind: "modifyCost" } & CostModifierFields)
  /** Play the object from another zone, to another location or at another timing. */
  | {
      readonly kind: "permission";
      readonly fromZone?: "hand" | "trash" | "mainDeck" | "banishment";
      readonly toLocation?: FilterLocation;
      /** "…to an open battlefield" (170.11.c): only the battlefields no one occupies or controls. */
      readonly openOnly?: true;
      /**
       * "…to an occupied enemy battlefield": only battlefields controlled by
       * `"enemy"` (or `"friendly"`), relative to the permission's player, that
       * are occupied (at least one unit there, 170.11.b).
       */
      readonly occupiedBy?: "friendly" | "enemy";
      /**
       * "…to a battlefield where there are enemy units": at least one unit
       * controlled by `"enemy"` (or `"friendly"`), relative to the permission's
       * player, is there; whoever controls the battlefield.
       */
      readonly occupiedByUnits?: "friendly" | "enemy";
      /**
       * "…to an occupied battlefield if an enemy unit is alone there": at
       * least one unit at the destination battlefield matches this filter,
       * evaluated relative to the permission's player ("enemy" is the
       * opponent of that player, `alone` reads that battlefield).
       */
      readonly battlefieldContains?: ObjectFilter;
      /** "…to a battlefield you conquered this turn": only those battlefields (471.1). */
      readonly conqueredThisTurn?: true;
      /** "…to a battlefield you're attacking": the ongoing Combat's battlefield, for its Attacker. */
      readonly attackingBattlefield?: true;
      /**
       * "Play me only to …": these are the card's only Locations (355.2.b);
       * the default Locations (Base, controlled battlefields, Ambush) do not apply.
       */
      readonly only?: true;
      readonly timing?: "action" | "reaction";
      readonly types?: readonly CardType[];
      /**
       * "You may play me to its battlefield": the battlefield of the object
       * paid for the card's additional cost `id` (Stalking Wolf), even after
       * the object was killed and is no longer there.
       */
      readonly locationOfPaidCost?: string;
    }
  /**
   * 756–758: the object cannot be chosen as a target (355.9.b). `by: "enemy"`:
   * only by spells and abilities its controller's opponents control ("I can't
   * be chosen by enemy spells and abilities", 757.1); without it, by none.
   * `sourceType` narrows it to spells or abilities. Conditions ("unless I'm in
   * combat") live in the passive's `condition`. Criteria ("all enemy units")
   * still affect it (355.10.d).
   */
  | {
      readonly kind: "untargetable";
      readonly by?: "enemy";
      readonly sourceType?: "spell" | "ability";
    }
  /**
   * 363–366, 757–758: a prohibition on a card (target is the card) or on a
   * player (target is the seat). The rules that perform each action read it
   * through `restrictions.ts`. `at: "here"` limits it to events at the
   * source's Location ("can't score here").
   */
  | {
      readonly kind: "restriction";
      readonly action: RestrictionAction;
      readonly at?: "here";
      /**
       * "…by enemy spells and abilities": only restricts actions performed by
       * an opponent of the card's controller (`RestrictionContext.sourceSeat`).
       * `"controller"` restricts only actions performed by the subject's controller
       * ("They can't move it this turn", Vex - Apathetic).
       */
      readonly by?: "enemy" | "controller";
      /**
       * "…with the named name": only the card the source named (`namedCard`,
       * Fallen Feline). Applies to `playSpell` / `playCard` reads that carry
       * the card's name (`RestrictionContext.cardName`).
       */
      readonly namedCard?: true;
      /**
       * "spells and abilities can't …": only restricts actions whose source
       * is a spell or an ability (`RestrictionContext.sourceType`). Without it
       * the restriction covers every source, including the rules' own Awaken.
       */
      readonly sourceType?: "spell" | "ability" | "spellOrAbility";
    }
  /**
   * 815.1.b: the player (`affects: { player }`) ignores [Tank] while assigning
   * combat damage. `at: "here"` limits it to the battlefield where the source
   * is ("…while assigning combat damage here", Dune Surfer).
   */
  | { readonly kind: "ignoreTank"; readonly at?: "here" }
  /**
   * 382–386, 816: the player's (`affects: { player }`) keyword-derived
   * triggered abilities don't trigger. `keyword` narrows it to one keyword
   * ("Your [Temporary] effects…"); without it, every keyword trigger. `at:
   * "here"` limits it to the battlefield where the source is (LeBlanc -
   * Everywhere At Once); the Base is not a battlefield.
   */
  | {
      readonly kind: "suppressTrigger";
      readonly keyword?: KeywordId;
      readonly at?: "here";
    }
  /**
   * "My hold effects are also conquer effects, and vice versa" (Skyfall of Areion):
   * the triggered abilities of the unit (target is the card) that name a Score method
   * (`trigger.method`) trigger on either one.
   */
  | { readonly kind: "equateScoreMethods" }
  /** 467.2.c.6: the unit (target is the card) must be assigned combat damage last. */
  | { readonly kind: "assignedLast" }
  /**
   * 142.4.b: any amount of the player's damage (`affects: { player }`) is
   * enough to kill enemy units ("Any amount of your damage is enough to kill
   * enemy units", Elder Dragon).
   */
  | { readonly kind: "anyDamageKills" }
  /**
   * 712–715: "your spells and abilities deal N Bonus Damage". It affects a
   * player (`affects: { player }`): every Deal of that player's spells and
   * abilities gets `amount` more damage, once however many instances there are
   * (714), and only when the Deal deals damage at all (715.4). Not a layer.
   * It may also affect the units a filter matches ("spells and abilities
   * affecting units here each deal 1 Bonus Damage", Void Gate): every Deal,
   * of either player, gets `amount` more damage on each of those units; it is
   * summed with the player's (714). A split Deal takes none of it (715.3).
   */
  | {
      readonly kind: "bonusDamage";
      readonly amount: number;
      /** "Abilities of friendly gear": only an ability whose source card is a gear. */
      readonly sourceKind?: "gearAbility";
    }
  /**
   * "You can look at their facedown cards this turn": the player (`target` is
   * the seat) sees the opponent's facedown cards in the projection. Public
   * data, read by `projection.ts`.
   */
  | { readonly kind: "seeFacedown" }
  /**
   * 703: "Buffs give an additional N Might to friendly units this turn". It
   * affects a player (`affects: { player }`): every Buff on a unit that player
   * controls is worth `1 + amount` Might instead of 1, read by `buffProvider`.
   * A card target affects that unit only (a filter gives one effect per unit
   * that matched when the effect was created).
   */
  | { readonly kind: "buffBonus"; readonly amount: number }
  /**
   * 315.3.b: "players only channel N runes at the start of their Channel
   * Phase" (Sandstone Chimera). It affects a player: the cap on the runes they
   * channel in their Channel Phase; the turn walk reads the most restrictive.
   */
  | { readonly kind: "channelLimit"; readonly amount: number }
  /**
   * "Your hold effects for holding here trigger an additional time": each
   * matching triggered ability of the affected player triggers `amount` extra
   * times. `at: "here"` and `method` narrow it to the battlefields and Score
   * methods the source applies to (Blue Sentinel).
   */
  | {
      readonly kind: "additionalTrigger";
      /** The event the extra trigger applies to; absent when `keyword` narrows it. */
      readonly event?: GameEvent["kind"];
      /** The keyword-derived trigger the extra trigger applies to ("your [Deathknell] effects"). */
      readonly keyword?: KeywordId;
      readonly method?: "conquer" | "hold";
      readonly at?: "here";
      readonly amount?: number;
    }
  /**
   * "Your Gold [ADD] an additional [1]": each Add step of a friendly object
   * matching `source` adds `energy`/`power` more while this effect applies to
   * its controller.
   */
  | {
      readonly kind: "bonusAdd";
      readonly source: ObjectFilter;
      readonly energy?: number;
      readonly power?: readonly PowerSymbol[];
    }
  /** How many extra cards may be hidden at the battlefield (`amount` each, 107.3.b). */
  | { readonly kind: "hideLimit"; readonly amount: number }
  /**
   * Changes to the cost to Hide (811.1.a, 422; 204.1.b). `ignore` makes Hide
   * cost nothing ("You can hide cards ignoring costs this turn"); `alternative`
   * adds a Base Cost the player may pay instead of [A] ("You may pay [1] to
   * hide a card with [Hidden] instead of [A]").
   */
  | {
      readonly kind: "hideCost";
      readonly ignore?: true;
      readonly alternative?: PoolCostExpr;
    }
  /** Skip the affected player's Draw Phase (315.4, 414). */
  | { readonly kind: "skipPhase"; readonly phase: "draw" }
  /**
   * A card that would go from anywhere other than the owner's Main Deck to
   * the affected player's Trash is Banished instead (Endless Riches).
   */
  | { readonly kind: "replaceTrash" }
  /** Increase the points needed to win the game by `amount` (194–196). */
  | { readonly kind: "victoryScore"; readonly amount: number }
  /**
   * 144.3: "Opponents must pay [Cost] for each unit beyond the first to move
   * multiple units to my battlefield at the same time." A passive on the
   * battlefield (Mageseeker Investigator) charges `perAdditionalUnit` for every
   * unit past the first of a Standard Move whose destination is the source's
   * battlefield (`at: "here"`).
   */
  | {
      readonly kind: "standardMoveCost";
      /** Charged for each unit past the first moved together to the battlefield. */
      readonly perAdditionalUnit?: PoolCostExpr;
      /** Charged once for any Standard Move to the battlefield ("to move one or more units"). */
      readonly flat?: PoolCostExpr;
      readonly at?: "here";
    };

/**
 * An `EffectOp` with its Might expressions already resolved to numbers: what a
 * stored or derived `ContinuousEffect` holds.
 */
export type ResolvedEffectOp =
  | Exclude<EffectOp, { readonly kind: "setBaseMight" } | { readonly kind: "modifyMight" }>
  | { readonly kind: "setBaseMight"; readonly value: number }
  | {
      readonly kind: "modifyMight";
      readonly amount: number;
      readonly min?: number;
      readonly max?: number;
    };

/** The actions a `restriction` op can prohibit (see `EffectOp`). */
export const RESTRICTION_ACTIONS = [
  /** The player cannot play cards of any type. */
  "playCard",
  /** The player cannot play spells. */
  "playSpell",
  /** The player cannot play units to a battlefield ("only to their base"). */
  "playUnitToBattlefield",
  /** The card cannot Move at all. */
  "move",
  /** The card cannot Move to a Base. */
  "moveToBase",
  /** The card cannot become ready. */
  "ready",
  /**
   * The Hidden card cannot be revealed (played from the Facedown Zone) here
   * ("Your opponents' [Hidden] cards can't be revealed here").
   */
  "revealHidden",
  /** The unit doesn't deal combat damage: its Might is left out of its side's total. */
  "dealCombatDamage",
  /** The player cannot Score battlefields. */
  "score",
  /** The player cannot gain points, from Scoring or anything else (194, 470.1). */
  "gainPoints",
  /** The card cannot be healed (419). */
  "heal",
  /** The card cannot be dealt damage. */
  "dealDamage" /** The card cannot be Countered (426). */,
  "counter",
] as const;

export type RestrictionAction = (typeof RESTRICTION_ACTIONS)[number];

/** An Energy and Power cost of a cost modifier (the parts paid from the Rune Pool). */
export interface PoolCostExpr {
  readonly energy?: number;
  readonly power?: CostExpr["power"];
}

/**
 * 356.4: "cost [`amount`] less". `component` limits it to the Energy or the
 * Power of the cost (356.4.c, applied before the discounts of the total,
 * 356.4.d); without it, it reduces the total's Energy. `min`: the cost this
 * discount alone cannot go below (356.4.e).
 */
export interface CostDiscount {
  /**
   * The component it reduces: Energy, Power or, with `"either"` ("cost [E]
   * or [A] less"), the one the play's controller chooses when paying (356.4.c).
   */
  readonly component?: "energy" | "power" | "either";
  /** "cost [amount] less": a fixed amount or one read when the cost is paid ("for each…"). */
  readonly amount: FixedAmount;
  readonly min?: FixedAmount;
}

/** The modifiers of a `modifyCost` op (see `EffectOp`). */
export interface CostModifierFields {
  /**
   * By default a modifier applies to playing a card. `equip` applies to an
   * Equip ability (and through Weaponmaster); `activated` to any activated
   * ability of the source or controller ("This ability costs [N] less");
   * `repeat` to the additional cost of a card's [Repeat] (820.1.d) only;
   * `optionalAdditional` to the optional additional costs the player pays
   * (Accelerate, Repeat, optional printed or granted costs).
   */
  readonly appliesTo?: "equip" | "activated" | "repeat" | "optionalAdditional" | "any";
  /**
   * Limit an `activated` (or `equip`) modifier to abilities derived from this
   * keyword ("[Empower] costs cost [1] less"): the ability id starts with
   * `kw:<keyword>:`.
   */
  readonly abilityKeyword?: KeywordId;
  /**
   * Limit the modifier to cards matching this filter ("spells with [Flow] you
   * play from your trash"). Read against the card being played, like
   * `ContinuousEffect.onlyCards` (a delayed or once window).
   */
  readonly onlyCards?: ObjectFilter;
  /**
   * "The first friendly card (or activated ability of a card) of this kind
   * played each turn": with `appliesTo: "activated"` it reads the source card's
   * filter against the activated abilities played this turn
   * (`activatedAbilitiesThisTurn`); otherwise against the cards played this
   * turn (`finalizedThisTurn`).
   */
  readonly firstPlayedThisTurn?: ObjectFilter;
  /** "Played here": the card being played is going to the modifier source's battlefield. */
  readonly playedHere?: true;
  /**
   * "The first unit or gear each player plays here on their turn": the card
   * is played to the modifier source's battlefield, it is that player's turn,
   * and no matching card was played there earlier this turn.
   */
  readonly firstPlayedHereThisTurn?: true;
  /** "On their turn": only while the play's controller is the Turn Player. */
  readonly onOwnTurn?: true;
  /**
   * 355.9, 383.4.b: "…that choose me": applies only when the play chose the
   * modifier's source as a target. `sourceType` narrows it to spells or
   * abilities ("your spells that choose me", Irelia - Graceful).
   */
  readonly choosesSource?: true;
  /**
   * "…that choose one or more <filter>": applies only when the play chose at
   * least one target matching `filter`, read relative to the play's controller
   * and the modifier's source ("units here that are friendly to it").
   */
  readonly choosesTarget?: ObjectFilter;
  readonly sourceType?: "spell" | "ability";
  /** An Equip Energy discount equal to the effective Might of the chosen Unit (206.1). */
  readonly discountByEquipTargetMight?: true;
  /** Shorthand: > 0 increases the Energy (356.3), < 0 discounts the total (356.4). */
  readonly energy?: number;
  /** Shorthand: Power symbols added to the cost (356.3). */
  readonly power?: CostExpr["power"];
  /**
   * "Ignore [Deflect] while paying …" (809.1.c): the Deflect of every target
   * chosen by this play is not charged (Decree of Insight, Heisho, Shell of
   * the World).
   */
  readonly ignoreDeflect?: true;
  readonly replaceBase?: PoolCostExpr;
  readonly ignore?: {
    readonly energy?: true;
    readonly power?: true;
    /** "Ignoring its cost" (356.1.b.1): both. */
    readonly all?: true;
  };
  readonly additional?: {
    readonly cost: CostExpr;
    readonly optional: boolean;
    /**
     * "If they do, they play it to this battlefield" (Dragon Roost): paying
     * this additional cost forces the played card to the source's battlefield
     * and makes that battlefield a legal Location for the play.
     */
    readonly toSourceBattlefield?: true;
    /** "If you do, reduce the cost…": a discount applied only when paid. */
    readonly discount?: { readonly energy?: number };
  };
  readonly increase?: PoolCostExpr;
  readonly discount?: CostDiscount;
  readonly setTotal?: PoolCostExpr;
}
