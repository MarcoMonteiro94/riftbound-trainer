/**
 * A basic rune's Add abilities (164.2): `exhaust` ([E]: Add [1]) and
 * `recycle` (Recycle this: Add [C]). Shared by the `activateRune` intent,
 * which needs Priority, and by the pay-costs step of playing a card (357.1.a),
 * where Add Reactions are activated without it (430.3).
 */

import type { Draft } from "immer";
import { markCleanup } from "./cleanup";
import type { Reject } from "./errors";
import {
  cardInstanceId,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
  type RuneAbility,
  type Seat,
} from "./types";
import { locateCard, moveCard } from "./zones";

/**
 * Activate `ability` of the rune `runeId` for `seat`, adding to `seat`'s Rune
 * Pool. Add abilities resolve at once: no chain item, no Priority change
 * (430.2). Only the rune's controller may activate it (191.4). `exhaust`
 * needs a ready rune; `recycle` sends it to the bottom of its owner's Rune
 * Deck (417.1.b), ready or not. Exhausting changes a status (124.2, 319.7)
 * and recycling takes the rune off the board (319.6), so both mark a Cleanup.
 * Who may activate it now (Priority) is the caller's check.
 */
export function activateRuneAbility(
  draft: Draft<GameState>,
  seat: Seat,
  runeId: string,
  ability: RuneAbility,
  defs: CardDefinitionMap,
  reject: Reject,
): GameEvent {
  const id = cardInstanceId(runeId);
  const rune = Object.hasOwn(draft.cards, id) ? draft.cards[id] : undefined;
  if (!rune) return reject("card_not_found", `No card ${runeId}`);
  const def = defs[rune.defId];
  if (def?.type !== "rune") return reject("invalid_target", `${runeId} is not a rune`);
  const where = locateCard(draft as GameState, id);
  if (where?.zone !== "base") {
    return reject("invalid_target", `Rune ${runeId} is not on the board`);
  }
  if (rune.controller !== seat) {
    return reject("not_controller", `Rune ${runeId} is controlled by ${rune.controller}`);
  }
  const pool = draft.runePools[seat];

  if (ability === "exhaust") {
    if (rune.exhausted) return reject("card_exhausted", `Rune ${runeId} is exhausted`);
    rune.exhausted = true;
    pool.energy += 1;
    markCleanup(draft, "statusChange"); // 319.7: Exhausted is a status (124.2).
    return { kind: "runeActivated", seat, rune: id, ability: "exhaust", added: { energy: 1 } };
  }

  const [domain, ...others] = def.domains;
  if (domain === undefined || others.length > 0) {
    return reject("invalid_target", `Rune ${runeId} is not a basic rune of one domain`);
  }
  moveCard(draft, id, { zone: "runeDeck", seat: rune.owner, position: "bottom" });
  pool.power[domain] += 1;
  markCleanup(draft, "boardChange"); // 319.6: the rune left the board.
  return {
    kind: "runeActivated",
    seat,
    rune: id,
    ability: "recycle",
    added: { power: domain, amount: 1 },
  };
}
