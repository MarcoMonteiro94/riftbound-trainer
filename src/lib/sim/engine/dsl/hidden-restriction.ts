/**
 * CR 811.1.d: a card played from face down chooses only at the battlefield
 * where it was hidden (for a permanent's play effect, the one it was played
 * to). `frame.hiddenAt` names that battlefield; this is the one filter over
 * the options already computed, for targets chosen while playing, finalizing
 * or resolving. Each choice is judged on its own (811.1.d.4).
 */

import { locateCard } from "../zones";
import type { CardInstanceId, GameState } from "../types";
import type { EvalContext } from "./evaluate";
import type { FilterZone, ObjectFilter } from "./filter";

/** Zones that are at no battlefield: a choice there cannot be restricted to one. */
const OFF_BOARD: ReadonlySet<FilterZone> = new Set([
  "hand",
  "trash",
  "banishment",
  "championZone",
  "mainDeck",
  "sideLegends",
  "collection",
  "chain",
]);

/**
 * 811.1.d.2–3: the filter's own text makes a choice at that battlefield
 * impossible: off the board, at a base, or "at another location" (than the
 * source, or than an earlier choice, which is made there).
 */
function cannotBeThere(filter: ObjectFilter): boolean {
  if (filter.zone !== undefined && OFF_BOARD.has(filter.zone)) return true;
  if (filter.location === "base" || filter.type === "spell" || filter.type === "legend")
    return true;
  const not = filter.not;
  return (
    not !== undefined &&
    (not.location === "here" || not.at !== undefined || not.atLocationOf !== undefined)
  );
}

/** Whether `id` is at the battlefield `battlefield`, or is that battlefield. */
function isAt(state: GameState, id: CardInstanceId, battlefield: CardInstanceId): boolean {
  const where = locateCard(state, id);
  if (
    where?.zone !== "battlefield" &&
    where?.zone !== "battlefieldCard" &&
    where?.zone !== "facedown"
  ) {
    return false;
  }
  return state.battlefields[where.battlefield]!.card === battlefield;
}

/** The options of `filter` that a choice made under `ctx` may take. */
export function withinHiddenBattlefield(
  state: GameState,
  ids: readonly CardInstanceId[],
  filter: ObjectFilter,
  ctx: Pick<EvalContext, "hiddenAt" | "source" | "sourceType">,
): CardInstanceId[] {
  const { hiddenAt } = ctx;
  if (hiddenAt === undefined || cannotBeThere(filter)) return [...ids];
  // 811.1.d.3.a: a play effect whose permanent left the board cannot tell
  // where it was played.
  if (ctx.sourceType === "ability" && ctx.source !== null) {
    const zone = locateCard(state, ctx.source)?.zone;
    if (zone !== "battlefield" && zone !== "base") return [];
  }
  return ids.filter((id) => isAt(state, id, hiddenAt));
}
