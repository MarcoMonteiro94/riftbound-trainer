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
import { ASSIGN_COMBAT_DAMAGE, type GameState, type PendingDecision } from "@/lib/sim/engine";

export type DecisionLayout = "top" | "objects" | "prompt";

/** Whether every option is a card in some player's Main Deck (look at the top, reveal). */
export function offBoardOptions(view: GameState, decision: PendingDecision): boolean {
  const options = decision.options.filter((option): option is string => typeof option === "string");
  if (options.length === 0 || options.length !== decision.options.length) return false;
  const decks = Object.values(view.players).map((player) => new Set<string>(player.mainDeck));
  return options.every((id) => decks.some((deck) => deck.has(id)));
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
