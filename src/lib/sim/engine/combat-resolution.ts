/**
 * The Resolution Step of Combat (468): the default `rules.combat.resolution`.
 *
 * The step is a sequence of Outstanding Tasks, each queued when the previous
 * one is done, so the Cleanups (and the FEPR) that follow a Task run before
 * the next one (468.2, 468.4, 468.6 reminders):
 *
 * 1. the Combat Cleanup (468.1): a Combat Special Cleanup, which inserts "3c.
 *    heal all units" and "3d. recall the Attackers if Defenders are still
 *    present" after the kill of lethal damage (`COMBAT_CLEANUP_STEPS`); its
 *    kills are attributed to the sources of the Combat damage (429.5.c.2);
 * 2. the Combat Result (468.3), stored in `CombatState.result`; a "No
 *    Result" with units of both players Stages a Showdown and a Combat there
 *    again (468.3.d.1);
 * 3. control (468.5): with nothing Staged there, the player with units there
 *    establishes control (`establishControl`, a Conquer when they had not
 *    Scored it this turn), Contested is cleared and a Hidden card of another
 *    controller is removed; with no units the battlefield becomes
 *    uncontrolled. A Cleanup follows, so a Conquer's Final Point ends the
 *    game (323.1) before the Combat ends;
 * 4. the end of the Combat (468.7): designations removed, the `end` hook
 *    ("at the end of combat" effects), "this combat" effects expire, the
 *    Showdown is over (`combatEnded`, with the result) and a Cleanup brings
 *    the state back to Neutral Open.
 *
 * Rule readings: the kill of 3a runs before the heal of 3c (the numbering of
 * 323 and 468.1.a), so a unit with lethal damage dies before it would be
 * healed. 3d recalls the Attackers only while Defenders are present; with no
 * Defender left they stay (literal reading of 468.1.a.2).
 *
 * "When I win/lose a combat" triggers come with Phase 3.
 */

import type { Draft } from "immer";
import { combatRules, type CombatContext, type CombatHook } from "./combat";
import { markCleanup, removeForeignHidden } from "./cleanup";
import { InternalEngineError } from "./errors";
import { expireThisCombatEffects } from "./layers";
import { perform } from "./replacement";
import { establishControl } from "./scoring";
import {
  SEATS,
  type BattlefieldState,
  type CardInstanceId,
  type CombatResult,
  type CombatState,
  type CombatTask,
  type CombatTaskStep,
  type GameState,
  type Seat,
} from "./types";

function battlefieldOf(draft: Draft<GameState>, id: CardInstanceId): Draft<BattlefieldState> {
  const bf = draft.battlefields.find((candidate) => candidate.card === id);
  if (!bf) throw new InternalEngineError(`${id} is not a battlefield`);
  return bf;
}

/** The Combat at `battlefield`, which must be in its Resolution Step. */
function resolvingCombat(draft: Draft<GameState>, battlefield: CardInstanceId): Draft<CombatState> {
  const combat = draft.showdown?.combat ?? null;
  if (
    combat === null ||
    draft.showdown!.battlefield !== battlefield ||
    combat.step !== "resolution"
  ) {
    throw new InternalEngineError(`No Combat Resolution Step at ${battlefield}`);
  }
  return combat;
}

/** The players with units at `bf`, in seat order. */
function seatsWithUnits(state: GameState, bf: BattlefieldState): Seat[] {
  return SEATS.filter((seat) => bf.units.some((id) => state.cards[id]!.controller === seat));
}

function queue(draft: Draft<GameState>, step: CombatTaskStep, battlefield: CardInstanceId): void {
  draft.pendingTasks.push({ kind: "combat", step, battlefield });
}

/**
 * 468.1–468.2: the Resolution Step at `battlefield` begins. The Combat
 * Cleanup becomes an Outstanding Task, then the Task that determines the
 * Combat Result. The Combat is in its `resolution` step (467.3).
 */
export const combatResolutionStep: CombatHook = (draft, battlefield) => {
  resolvingCombat(draft, battlefield);
  markCleanup(draft, "combatResolution", { special: "combat" });
  queue(draft, "result", battlefield);
};

/** Handle one Task of the Resolution Step (called by `runTasks`). */
export function runCombatTask(draft: Draft<GameState>, task: CombatTask, ctx: CombatContext): void {
  const steps: Record<CombatTaskStep, typeof determineResult> = {
    result: determineResult,
    control: resolveControl,
    end: endCombat,
  };
  steps[task.step](draft, task.battlefield, ctx);
}

/**
 * 468.3: a player who has units at the battlefield while the other has none
 * won the Combat and the other lost it (468.3.a–b). "No Result" when units
 * were recalled in step 3d, when both players have units there or when
 * neither has (468.3.d); with units of both, a Showdown and a Combat are
 * Staged there again (468.3.d.1). Then the control Task (468.4).
 */
function determineResult(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: CombatContext,
): void {
  const combat = resolvingCombat(draft, battlefield);
  const bf = battlefieldOf(draft, battlefield);
  const present = seatsWithUnits(draft as GameState, bf).filter(
    (seat) => seat === combat.attacker || seat === combat.defender,
  );
  let result: CombatResult = "noResult";
  if (combat.recalled !== true && present.length === 1) {
    const winner = present[0]!;
    result = { winner, loser: winner === combat.attacker ? combat.defender : combat.attacker };
  }
  combat.result = result;
  const tie = result === "noResult" && present.length === 2;
  if (tie) {
    // 468.3.d.1: the tie is a replaceable event; by default it Stages a
    // Showdown and a Combat there again (`restage`); a replacement can
    // recall all units instead (Symbol of the Solari).
    const executed = perform(
      draft,
      {
        kind: "combatTie",
        battlefield,
        attacker: combat.attacker,
        defender: combat.defender,
      },
      { rules: ctx.rules, defs: ctx.defs, events: ctx.events },
    );
    if (executed.some(({ event }) => event.kind === "combatTie")) restage(draft, bf, ctx);
  } else {
    restage(draft, bf, ctx);
  }
  queue(draft, "control", battlefield);
}

/**
 * 468.3.d.1: with "No Result" and units of both players still at `bf`, a
 * Showdown and a Combat are Staged there. Returns whether that applies. It
 * is idempotent and runs again in the later Tasks: a Cleanup that runs while
 * the Combat is ongoing unstages both (steps 6 and 7), and must not undo it.
 */
function restage(draft: Draft<GameState>, bf: Draft<BattlefieldState>, ctx: CombatContext) {
  const combat = draft.showdown!.combat!;
  const both = seatsWithUnits(draft as GameState, bf as BattlefieldState).length === 2;
  if (combat.result !== "noResult" || !both) return false;
  if (!bf.staged.showdown) {
    bf.staged.showdown = true;
    ctx.events.push({ kind: "showdownStaged", battlefield: bf.card });
  }
  if (!bf.staged.combat) {
    bf.staged.combat = true;
    ctx.events.push({ kind: "combatStaged", battlefield: bf.card });
  }
  return true;
}

/**
 * 468.5: with no Showdown or Combat Staged at the battlefield, the only
 * player with units there establishes control (468.5.e: not necessarily the
 * one who applied Contested), which is a Conquer when they had not Scored it
 * this turn (468.5.d); with no units there it becomes uncontrolled
 * (468.5.b). Contested is cleared (468.5.a) and a Hidden card of another
 * controller is removed (468.5.c), and a Cleanup follows (a Final Point ends
 * the game there, 323.1). Then the Task that ends the Combat (468.6).
 *
 * With a Showdown and a Combat Staged again (468.3.d.1) no Cleanup runs
 * before the Combat ends: while it is ongoing, steps 6 and 7 would unstage
 * them, and step 7 would only stage the Combat again afterwards.
 */
function resolveControl(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: CombatContext,
): void {
  resolvingCombat(draft, battlefield);
  const bf = battlefieldOf(draft, battlefield);
  const restaged = restage(draft, bf, ctx);
  if (!restaged && !bf.staged.showdown && !bf.staged.combat) {
    const present = seatsWithUnits(draft as GameState, bf);
    if (present.length === 1) {
      establishControl(draft, battlefield, present[0]!, ctx);
      // 196: the Conquer's draw can end the game through Burn Out (432.3.c.1).
      if (draft.status.kind === "finished") return;
    } else if (present.length === 0 && bf.controller !== null) {
      ctx.events.push({ kind: "battlefieldControlLost", battlefield, seat: bf.controller });
      bf.controller = null;
    }
    bf.contestedBy = null;
    removeForeignHidden(draft, bf, ctx.events);
    markCleanup(draft, "combatResolution");
  }
  queue(draft, "end", battlefield);
}

/**
 * 468.7: the Combat ends. The Attacker and Defender designations go
 * (468.7.a), "at the end of combat" effects happen (468.7.b, the `end`
 * hook) and every "this combat" effect expires (468.7.c). Then the Showdown
 * is over and a Cleanup follows (319.1: the state is Neutral again).
 */
function endCombat(draft: Draft<GameState>, battlefield: CardInstanceId, ctx: CombatContext): void {
  const combat = resolvingCombat(draft, battlefield);
  const result = combat.result;
  if (result === undefined) {
    throw new InternalEngineError(`The Combat at ${battlefield} ends without a result`);
  }
  restage(draft, battlefieldOf(draft, battlefield), ctx);
  combat.designations = {};
  combatRules(ctx).end(draft, battlefield, ctx);
  if (draft.status.kind === "finished") return;
  const excessDamage = combat.excessDamage
    ? { p1: combat.excessDamage.p1, p2: combat.excessDamage.p2 }
    : undefined;
  draft.lastCombat = {
    battlefield,
    attacker: combat.attacker,
    defender: combat.defender,
    result,
    excessDamage: excessDamage ?? { p1: 0, p2: 0 },
  };
  expireThisCombatEffects(draft, ctx.events);
  draft.showdown = null;
  ctx.events.push({
    kind: "combatEnded",
    battlefield,
    result,
    ...(excessDamage === undefined ? {} : { excessDamage }),
  });
  markCleanup(draft, "openClosedTransition");
}
