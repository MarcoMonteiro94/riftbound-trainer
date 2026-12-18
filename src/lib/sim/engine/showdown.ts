/**
 * Non-Combat Showdowns and Focus (313, 341–348).
 *
 * A unit arriving at a battlefield its controller does not control applies
 * Contested (190.3.a). Cleanup step 6 then Stages a Showdown there (323.7),
 * and step 9 starts one in a Neutral Open State, the Turn Player choosing
 * among several (323.11). The player who applied Contested gains Focus (345)
 * and, with no chain, Priority (335.1, `awardPriority`). With Focus a player
 * plays a legally timed card (the chain passes Focus when it closes, 346, in
 * `chain.ts`) or passes Focus (`passFocus`); once every player has passed in
 * sequence the Showdown ends (347.2.a, 348). A Non-Combat Showdown then gives
 * control of the battlefield to the only player with units there (348.2.a).
 *
 * Combat Showdowns (348.1, 323.13) belong to Combat (`combat.ts`); "start of showdown"
 * effects are Phase 3 (`EngineRules.showdown.start`).
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { unitedSeatsAt } from "./battlefields";
import { closeCombatShowdown } from "./combat";
import { requestDecision } from "./decisions";
import { InternalEngineError } from "./errors";
import { establishControl } from "./scoring";
import {
  SEATS,
  opponentOf,
  type BattlefieldState,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";

export interface ShowdownContext {
  readonly defs: CardDefinitionMap;
  /** Where the Showdown pushes the events it produces. */
  readonly events: GameEvent[];
  /** The rules of this call (Showdown and Combat hooks, decision kinds). */
  readonly rules: EngineRules;
}

export type ShowdownHook = (
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: ShowdownContext,
) => void;

/** The hooks around a Showdown, part of `EngineRules`. */
export interface ShowdownRules {
  /** "Start of showdown" effects (Phase 3). */
  readonly start: ShowdownHook;
}

const noShowdownEffect: ShowdownHook = () => {};

/** No Showdown effects: what every call uses unless its rules say otherwise. */
export const DEFAULT_SHOWDOWN_RULES: ShowdownRules = Object.freeze({
  start: noShowdownEffect,
});

/** The `chooseBattlefield` purpose that starts a Showdown (323.11). */
export const START_SHOWDOWN = "startShowdown";

function hasUnitsAt(state: GameState, bf: BattlefieldState, seat: Seat): boolean {
  return bf.units.some((id) => state.cards[id]!.controller === seat);
}

function battlefieldOf(draft: Draft<GameState>, id: CardInstanceId): Draft<BattlefieldState> {
  const bf = draft.battlefields.find((candidate) => candidate.card === id);
  if (!bf) throw new InternalEngineError(`${id} is not a battlefield`);
  return bf;
}

/* ---------------------------------------------------------------- */
/*  Cleanup steps 6 and 9                                           */
/* ---------------------------------------------------------------- */

/**
 * 323.7, step 6: a Showdown is Staged at each battlefield Contested by a
 * player who still has units there (323.7.a), with no Showdown or Combat
 * ongoing there; it stops being Staged when that no longer holds. A
 * battlefield where a Combat is ongoing has the Showdown ongoing too (462),
 * so one check covers both.
 */
export function stageShowdowns(draft: Draft<GameState>, ctx: ShowdownContext): boolean {
  let changed = false;
  for (const bf of draft.battlefields) {
    const applier = bf.contestedBy;
    const staged =
      applier !== null &&
      draft.showdown?.battlefield !== bf.card &&
      hasUnitsAt(draft as GameState, bf, applier);
    if (staged === bf.staged.showdown) continue;
    bf.staged.showdown = staged;
    if (staged) ctx.events.push({ kind: "showdownStaged", battlefield: bf.card });
    changed = true;
  }
  return changed;
}

/**
 * 323.11, step 9: in a Neutral Open State (no Showdown, no chain), with one or
 * more Showdowns Staged at battlefields without a Combat Staged, the Turn
 * Player chooses one (`chooseBattlefield`, answered by the engine when there
 * is only one) and the Showdown begins there (`beginShowdown`). A battlefield
 * with units of different players is left out: there the Showdown opens as
 * the first step of a Combat (344.1, 344.2), which step 7 Stages.
 */
export function startShowdown(draft: Draft<GameState>, ctx: ShowdownContext): boolean {
  if (draft.showdown !== null || draft.chain.items.length > 0 || draft.resolving) return false;
  const options = draft.battlefields
    .filter(
      (bf) =>
        bf.staged.showdown &&
        !bf.staged.combat &&
        SEATS.filter((seat) => hasUnitsAt(draft as GameState, bf, seat)).length < 2,
    )
    .map((bf) => bf.card);
  if (options.length === 0) return false;
  requestDecision(draft, draft.turn.turnPlayer, "chooseBattlefield", options, ctx, {
    purpose: START_SHOWDOWN,
  });
  return true;
}

/**
 * 344.2, 345: a Non-Combat Showdown begins at `battlefield`: it stops being
 * Staged there and the player who applied Contested gains Focus.
 */
export function beginShowdown(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: ShowdownContext,
): void {
  const bf = battlefieldOf(draft, battlefield);
  const focus = bf.contestedBy;
  if (focus === null || draft.showdown !== null) {
    throw new InternalEngineError(`Cannot begin a Showdown at ${battlefield}`);
  }
  bf.staged.showdown = false;
  draft.showdown = {
    battlefield,
    kind: "nonCombat",
    focus,
    focusPasses: [],
    combat: null,
    united: unitedSeatsAt(draft, battlefield),
  };
  ctx.events.push({ kind: "showdownStarted", battlefield, focus });
  ctx.rules.showdown.start(draft, battlefield, ctx);
}

/* ---------------------------------------------------------------- */
/*  Focus (346–347)                                                 */
/* ---------------------------------------------------------------- */

/**
 * Focus goes to the next player in turn order after the one who holds it
 * (346, 347.1.b, 347.2.b): in a Duel, the other seat.
 */
export function passFocusOn(draft: Draft<GameState>, events: GameEvent[]): void {
  const showdown = draft.showdown;
  if (showdown?.focus == null) throw new InternalEngineError("No Focus to pass");
  const from = showdown.focus;
  const to = opponentOf(from);
  showdown.focus = to;
  events.push({ kind: "focusPassed", battlefield: showdown.battlefield, from, to });
}

/**
 * 347.2: `seat` passes Focus. When every player has passed in sequence the
 * Showdown closes (347.2.a, `endShowdown`) and this returns true; otherwise
 * the next player gains Focus (347.2.b). The caller has checked that `seat`
 * holds Focus with an empty chain.
 */
export function passFocus(draft: Draft<GameState>, seat: Seat, ctx: ShowdownContext): boolean {
  const showdown = draft.showdown!;
  if (!showdown.focusPasses.includes(seat)) showdown.focusPasses.push(seat);
  if (SEATS.every((s) => showdown.focusPasses.includes(s))) {
    endShowdown(draft, ctx, seat);
    return true;
  }
  passFocusOn(draft, ctx.events);
  return false;
}

/* ---------------------------------------------------------------- */
/*  The end of a Showdown (348)                                     */
/* ---------------------------------------------------------------- */

/**
 * 348: every player passed Focus; the Showdown closes. A Combat Showdown goes
 * on with the remaining steps of Combat (348.1, `closeCombatShowdown`). A Non-Combat one
 * (348.2.a): if only one player has units at the battlefield, control is
 * established or re-established there (`establishControl`, which Conquers
 * when that player did not control it, 348.2.a.1), so it stops being
 * Contested (190.3.b). Then the Showdown is over (`showdownEnded`). A
 * battlefield left with no units keeps Contested until the next Cleanup
 * removes it (190.3.b.1, step 8). The caller marks that Cleanup. `passedBy` é quem passou por último (o
 * pass que fechou o Showdown não emite `focusPassed`; o log o lê daqui, #733).
 */
export function endShowdown(draft: Draft<GameState>, ctx: ShowdownContext, passedBy?: Seat): void {
  const showdown = draft.showdown;
  if (showdown === null) throw new InternalEngineError("No Showdown to end");
  const battlefield = showdown.battlefield;
  if (showdown.kind === "combat") {
    closeCombatShowdown(draft, ctx);
    return;
  }
  const bf = battlefieldOf(draft, battlefield);
  const present = SEATS.filter((seat) => hasUnitsAt(draft as GameState, bf, seat));
  const ended: GameEvent =
    passedBy === undefined
      ? { kind: "showdownEnded", battlefield }
      : { kind: "showdownEnded", battlefield, passedBy };
  // #776: o último pass e o fim do Showdown vêm antes da conquista que ele causa (348.2.a),
  // então `showdownEnded` entra no log antes dos eventos de `establishControl`.
  const endedAt = ctx.events.length;
  if (present.length === 1) {
    establishControl(draft, battlefield, present[0]!, ctx);
    // 196: the Conquer's draw can end the game through Burn Out (432.3.c.1).
    if (draft.status.kind === "finished") return;
    bf.contestedBy = null;
  }
  draft.showdown = null;
  ctx.events.splice(endedAt, 0, ended);
}
