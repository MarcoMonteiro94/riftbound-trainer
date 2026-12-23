/**
 * Where a pending decision sits on the table (#474, spec §9):
 *
 * - `top`: a choice among cards the table doesn't show (looked at or revealed
 *   from a Main Deck) drops as a sheet from the top, with the cards in large.
 * - `objects`: targets on the table itself; the panel stays out of the way so
 *   the table keeps every target in sight.
 * - `prompt`: everything else (options, a player, a name, top or bottom, a
 *   restricted pool) is a compact prompt over the battlefields.
 */
import {
  ASSIGN_COMBAT_DAMAGE,
  locateCard,
  type CardInstanceId,
  type GameState,
  type PendingDecision,
  type Seat,
} from "@/lib/sim/engine";

export type DecisionLayout = "top" | "objects" | "prompt";

/** Whether every option is a card in some player's Main Deck (look at the top, reveal). */
export function offBoardOptions(view: GameState, decision: PendingDecision): boolean {
  const options = decision.options.filter((option): option is string => typeof option === "string");
  if (options.length === 0 || options.length !== decision.options.length) return false;
  const decks = Object.values(view.players).map((player) => new Set<string>(player.mainDeck));
  return options.every((id) => decks.some((deck) => deck.has(id)));
}

/**
 * #684: a choice of objects that `seat` makes among cards of its own hand (a
 * discard), with none on the opponent's side of the table. On a landscape
 * phone its bar goes to the top, over the opponent's row, so the hand at the
 * bottom stays in sight and is tapped directly.
 */
export function pickFromHand(
  view: GameState,
  decision: PendingDecision | null,
  seat: Seat,
): boolean {
  if (decision === null || decision.kind !== "chooseObjects" || decision.seat !== seat) {
    return false;
  }
  const ids = decision.options.filter((option): option is string => typeof option === "string");
  const hand = new Set<string>(view.players[seat].hand);
  const opponent = view.players[seat === "p1" ? "p2" : "p1"];
  const across = new Set<string>([
    ...opponent.hand,
    ...opponent.base,
    ...opponent.championZone,
    ...opponent.legendZone,
  ]);
  return ids.some((id) => hand.has(id)) && !ids.some((id) => across.has(id));
}

/** #1389: a Location to play to is picked on the table, like the destination of a unit play. */
export function playLocationChoice(decision: PendingDecision | null): boolean {
  return decision?.kind === "chooseLocation" && decision.params.play === true;
}

/** #1418: a Move destination is picked on the table too ("Move here"), with the panel open. */
export function moveDestinationChoice(decision: PendingDecision | null): boolean {
  return decision?.kind === "chooseLocation" && decision.params.move === true;
}

export function decisionLayout(
  view: GameState,
  decision: PendingDecision | null,
): DecisionLayout | null {
  if (decision === null) return null;
  if (decision.kind === "chooseObjects") return offBoardOptions(view, decision) ? "top" : "objects";
  return playLocationChoice(decision) || moveDestinationChoice(decision) ? "objects" : "prompt";
}

/**
 * #534: a prompt whose subject sits on the table (damage split among units,
 * combat damage): on a phone it keeps off the battlefield row so those units
 * stay in sight while the damage is assigned.
 */
export function promptOnTable(decision: PendingDecision | null): boolean {
  return (
    decision !== null && (decision.kind === "distribute" || decision.kind === ASSIGN_COMBAT_DAMAGE)
  );
}

/**
 * #1309: the side of the table a set of legal `chooseObjects` targets sits on,
 * relative to the deciding seat: "you" (your Base, runes, hand or a unit/gear
 * you control), "opponent" (the other seat's cards) or "both".
 */
export type TableTargetSide = "you" | "opponent" | "both";

/** Which side of the table the card a target sits with, or null when it is not on the table. */
function tableSideOf(view: GameState, id: string): Seat | "both" | null {
  const cardId = id as CardInstanceId;
  const where = locateCard(view, cardId);
  if (where === null) return null;
  if (where.zone === "battlefieldCard" || where.zone === "facedown") return "both";
  if (where.zone === "battlefield") {
    const card = view.cards[cardId];
    if (!card) return "both";
    // A card Attached to a unit sits on that unit's side of the table, not its
    // payer's side (e.g. an Equipment attached to an opponent's unit).
    const host = card.attachedTo === undefined ? undefined : view.cards[card.attachedTo];
    return host?.controller ?? card.controller ?? "both";
  }
  if (where.zone === "chain") return null;
  return where.seat;
}

/**
 * #1309: the side of the table the legal targets of a `chooseObjects` are on,
 * relative to the deciding seat, or null when the choice is not on the table
 * (other kinds, cards looked at on a deck, targets outside the table). A target
 * on the table without a side (a battlefield) counts as "both", so the compact
 * bar keeps it reachable instead of falling back to the old centred panel.
 */
export function tableTargetSide(
  view: GameState,
  decision: PendingDecision | null,
  seat: Seat,
): TableTargetSide | null {
  if (decision === null || decision.kind !== "chooseObjects") return null;
  if (offBoardOptions(view, decision)) return null;
  if (decision.options.length === 0) return null;
  if (!decision.options.every((option): option is string => typeof option === "string")) {
    return null;
  }
  let yours = 0;
  let theirs = 0;
  let neutral = false;
  for (const id of decision.options) {
    const side = tableSideOf(view, id);
    if (side === null) return null;
    if (side === "both") neutral = true;
    else if (side === seat) yours += 1;
    else theirs += 1;
  }
  if (neutral || (yours > 0 && theirs > 0)) return "both";
  return yours > 0 ? "you" : "opponent";
}

/**
 * #1309: where the decision bar goes on a landscape phone: the edge opposite
 * the legal targets, or `compact` (a one-line bar) when both sides hold them.
 */
export type DecisionBar = "top" | "bottom" | "compact";

export function decisionBarForTargets(
  view: GameState,
  decision: PendingDecision | null,
  seat: Seat,
): DecisionBar | null {
  const side = tableTargetSide(view, decision, seat);
  if (side === null) return null;
  if (side === "both") return "compact";
  return side === "you" ? "top" : "bottom";
}

interface TargetPick {
  /** The choice is the targets of a play (target mode: the toast with Cancel). */
  readonly targeting: boolean;
  /** The objects are on the table, not cards looked at from a deck. */
  readonly onTable: boolean;
  readonly bounds: { readonly min: number; readonly max: number };
  /** Every legal target belongs to the deciding seat (#735). */
  readonly onlyFriendly?: boolean;
}

/**
 * #579 (§8): the single target of a play is chosen with one tap on the table,
 * which confirms it and puts the play on the chain. "Up to 1", several targets,
 * and a target choice where every legal target is friendly (#735: the player
 * must confirm in a second click) keep Confirm.
 */
export function confirmsOnTap({ targeting, onTable, bounds, onlyFriendly }: TargetPick): boolean {
  return targeting && onTable && bounds.min === 1 && bounds.max === 1 && onlyFriendly !== true;
}

/**
 * #579 (§12): the phone sheet of a play's targets. A single target needs none
 * (the toast asks and cancels); several, or a tap the engine refused, keep the
 * sheet, folded by default for several so the hand stays in sight. #735: a
 * single target that is friendly-only also stays hidden, because the toast
 * carries the warning and the Confirm button. Every other choice of objects
 * keeps its open sheet.
 */
export function targetPickSheet(
  pick: TargetPick & { readonly selected: number },
): "hidden" | "collapsed" | "open" {
  if (!pick.targeting || !pick.onTable) return "open";
  if (pick.bounds.min === 1 && pick.bounds.max === 1) {
    if (confirmsOnTap(pick)) return pick.selected === 0 ? "hidden" : "open";
    if (pick.onlyFriendly === true) return "hidden";
  }
  return "collapsed";
}

/**
 * #578 (spec §7, §9): the optional effect ("you may") of the resolving Chain
 * item. It is asked next to that item, naming its card, instead of in the
 * middle of the battlefields. A keyword's choice while playing a card or a
 * replacement's choice is not asked by the top of the Chain.
 */
export function decisionFromChain(view: GameState, decision: PendingDecision | null): boolean {
  return (
    decision !== null &&
    decision.kind === "yesNo" &&
    decision.params.keyword === undefined &&
    decision.params.replacement !== true &&
    view.chain.items.length > 0
  );
}
