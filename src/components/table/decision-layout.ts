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

export function decisionLayout(
  view: GameState,
  decision: PendingDecision | null,
): DecisionLayout | null {
  if (decision === null) return null;
  if (decision.kind === "chooseObjects") return offBoardOptions(view, decision) ? "top" : "objects";
  return "prompt";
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
