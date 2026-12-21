/**
 * Combat: staging, opening with the Combat Showdown and the Attacker and
 * Defender designations (323.2, 323.8–323.9, 323.12–323.13, 461–466, 348.1).
 *
 * A Combat is Staged at a Contested battlefield with units of two opposing
 * players (Cleanup step 7) and stops being Staged when that no longer holds
 * (7a). In a Neutral Open State the Turn Player chooses one Staged Combat
 * (step 10, `chooseBattlefield`, answered by the engine with one option) and
 * it opens with a Combat Showdown; in a Showdown Open State a Staged Combat
 * at the battlefield of the ongoing Non-Combat Showdown turns it into a
 * Combat Showdown (step 10a). The Combat lives in `GameState.showdown.combat`.
 *
 * The Combat Showdown uses the same Focus and `passFocus` as a Non-Combat one;
 * when it closes (348.1) the Combat goes to its Damage Step and the engine
 * calls `rules.combat.damage`. The places where Combat effects happen are the
 * hooks of `CombatRules`, carried by `EngineRules` (never module state):
 * `start` (466.2.b), `designated` (466.2.d), `damage` (467, by default the
 * Combat Damage Step of `combat-damage.ts`), `resolution` (468, by default the
 * Resolution Step of `combat-resolution.ts`) and `end` (468.7.b).
 */

import type { Draft } from "immer";
import { unitedSeatsAt } from "./battlefields";
import type { EngineRules } from "./chain";
import { combatDamageStep } from "./combat-damage";
import { combatResolutionStep } from "./combat-resolution";
import { requestDecision } from "./decisions";
import { InternalEngineError } from "./errors";
import {
  SEATS,
  opponentOf,
  type BattlefieldState,
  type CardDefinitionMap,
  type CardInstanceId,
  type CombatDesignation,
  type CombatState,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";
import { moveAttachmentsWith, moveCard } from "./zones";

export interface CombatContext {
  readonly defs: CardDefinitionMap;
  /** Where Combat pushes the events it produces. */
  readonly events: GameEvent[];
  /** The rules of this call (Combat and Showdown hooks, decision kinds). */
  readonly rules: EngineRules;
}

/** A place where Combat effects happen, at the Combat's battlefield. */
export type CombatHook = (
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: CombatContext,
) => void;

/** The hooks of a Combat, part of `EngineRules`. */
export interface CombatRules {
  /** 466.2.b: start of combat effects (Phase 3). */
  readonly start: CombatHook;
  /** 466.2.d: triggers of the designations, Attack and Defend (Phase 3). */
  readonly designated: CombatHook;
  /** 348.1, 467: the Combat Damage Step, after the Combat Showdown closes. */
  readonly damage: CombatHook;
  /** 467.3, 468: the Resolution Step, after the Combat Damage Step. */
  readonly resolution: CombatHook;
  /** 468.7.b: "at the end of combat" effects (Phase 3). */
  readonly end: CombatHook;
}

const noCombatEffect: CombatHook = () => {};

/**
 * 467 and 468 through wrappers: `combat-damage.ts` and `combat-resolution.ts`
 * reach this module back through their imports, so their exports may not
 * exist yet while this one loads.
 */
const defaultCombatDamage: CombatHook = (draft, battlefield, ctx) =>
  combatDamageStep(draft, battlefield, ctx);
const defaultCombatResolution: CombatHook = (draft, battlefield, ctx) =>
  combatResolutionStep(draft, battlefield, ctx);

/**
 * What every call uses unless its rules say otherwise: no Combat effects, the
 * Combat Damage Step of 467 and the Resolution Step of 468.
 */
export const DEFAULT_COMBAT_RULES: CombatRules = Object.freeze({
  start: noCombatEffect,
  designated: noCombatEffect,
  damage: defaultCombatDamage,
  resolution: defaultCombatResolution,
  end: noCombatEffect,
});

/** The Combat hooks of `ctx`. */
export function combatRules(ctx: CombatContext): CombatRules {
  return ctx.rules.combat;
}

/** The `chooseBattlefield` purpose that starts a Combat (323.12, 463.1). */
export const START_COMBAT = "startCombat";

function hasUnitsAt(state: GameState, bf: BattlefieldState, seat: Seat): boolean {
  return bf.units.some((id) => state.cards[id]!.controller === seat);
}

function battlefieldOf(draft: Draft<GameState>, id: CardInstanceId): Draft<BattlefieldState> {
  const bf = draft.battlefields.find((candidate) => candidate.card === id);
  if (!bf) throw new InternalEngineError(`${id} is not a battlefield`);
  return bf;
}

/** The ongoing Combat with its battlefield, or null. */
function ongoingCombat(
  draft: Draft<GameState>,
): { combat: Draft<CombatState>; bf: Draft<BattlefieldState> } | null {
  const combat = draft.showdown?.combat ?? null;
  if (combat === null) return null;
  return { combat, bf: battlefieldOf(draft, draft.showdown!.battlefield) };
}

/** The designation of `seat` in `combat`, if it takes part (466.2.c). */
function designationOf(combat: CombatState, seat: Seat): CombatDesignation | undefined {
  if (seat === combat.attacker) return "attacker";
  if (seat === combat.defender) return "defender";
  return undefined;
}

/* ---------------------------------------------------------------- */
/*  Cleanup step 2: designations (323.2)                            */
/* ---------------------------------------------------------------- */

/**
 * 323.2, step 2: during a Combat, a unit at its battlefield without its
 * controller's designation gains it (323.2.a, 466.2.c.3.a), replacing the
 * opposite one (323.2.b); a designated unit no longer there loses it
 * (323.2.c). A unit that died or left has a new id (124), so its key goes too.
 * With `events`, a designation gained is reported as `unitDesignated` (for the
 * Attack and Defend Triggers of a unit that arrives after the Combat opened,
 * #209): the opening itself reports the units there as `combatStarted`.
 */
export function combatDesignations(draft: Draft<GameState>, events?: GameEvent[]): boolean {
  const ongoing = ongoingCombat(draft);
  if (ongoing === null) return false;
  const { combat, bf } = ongoing;
  const designations = combat.designations as Record<CardInstanceId, CombatDesignation>;
  const present = new Set<CardInstanceId>(bf.units);
  let changed = false;
  for (const unit of Object.keys(designations) as CardInstanceId[]) {
    if (present.has(unit)) continue;
    delete designations[unit];
    changed = true;
  }
  for (const unit of bf.units) {
    const wanted = designationOf(combat as CombatState, draft.cards[unit]!.controller);
    if (designations[unit] === wanted) continue;
    if (wanted === undefined) delete designations[unit];
    else {
      designations[unit] = wanted;
      events?.push({
        kind: "unitDesignated",
        battlefield: draft.showdown!.battlefield,
        unit,
        role: wanted,
        seat: draft.cards[unit]!.controller,
      });
    }
    changed = true;
  }
  return changed;
}

/* ---------------------------------------------------------------- */
/*  Cleanup steps 7 and 7a: staging (323.8–323.9)                   */
/* ---------------------------------------------------------------- */

/**
 * 323.8, step 7: a Combat is Staged at each battlefield Contested with units
 * of two opposing players there and no Combat ongoing there. 323.9, step 7a
 * (463.2): it stops being Staged when those units are no longer both present
 * before it opens.
 */
export function stageCombats(draft: Draft<GameState>, ctx: CombatContext): boolean {
  let changed = false;
  for (const bf of draft.battlefields) {
    const ongoing = draft.showdown?.battlefield === bf.card && draft.showdown.kind === "combat";
    const opposing = SEATS.filter((seat) => hasUnitsAt(draft as GameState, bf, seat)).length >= 2;
    const staged = bf.contestedBy !== null && opposing && !ongoing;
    if (staged === bf.staged.combat) continue;
    bf.staged.combat = staged;
    if (staged) ctx.events.push({ kind: "combatStaged", battlefield: bf.card });
    changed = true;
  }
  return changed;
}

/* ---------------------------------------------------------------- */
/*  Cleanup steps 10 and 10a: opening (323.12–323.13, 466)          */
/* ---------------------------------------------------------------- */

/**
 * 323.12, step 10 (462, 463.1): in a Neutral Open State with Combats Staged,
 * the Turn Player chooses one (`chooseBattlefield`) and it opens with a Combat
 * Showdown (`beginCombat`). 323.13, step 10a (462.1): in a Showdown Open
 * State, a Combat Staged where the Non-Combat Showdown is ongoing turns that
 * Showdown into a Combat Showdown. Nothing opens while the chain is open or
 * an item resolves.
 */
export function startCombat(draft: Draft<GameState>, ctx: CombatContext): boolean {
  if (draft.chain.items.length > 0 || draft.resolving) return false;
  const showdown = draft.showdown;
  if (showdown !== null) {
    if (showdown.kind !== "nonCombat") return false;
    if (!battlefieldOf(draft, showdown.battlefield).staged.combat) return false;
    openCombat(draft, showdown.battlefield, ctx);
    return true;
  }
  const options = draft.battlefields.filter((bf) => bf.staged.combat).map((bf) => bf.card);
  if (options.length === 0) return false;
  requestDecision(draft, draft.turn.turnPlayer, "chooseBattlefield", options, ctx, {
    purpose: START_COMBAT,
  });
  return true;
}

/** 323.12: the Turn Player chose `battlefield`; its Combat opens with a Combat Showdown. */
export function beginCombat(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: CombatContext,
): void {
  if (draft.showdown !== null || !battlefieldOf(draft, battlefield).staged.combat) {
    throw new InternalEngineError(`Cannot begin a Combat at ${battlefield}`);
  }
  openCombat(draft, battlefield, ctx);
}

/**
 * 466.2: the Combat opens at `battlefield`, with a new Combat Showdown or by
 * turning the ongoing Non-Combat Showdown there into one. In the order of
 * 466.2.a: start of combat effects (466.2.b, with start of showdown effects
 * when the Showdown is new); the player who applied Contested is the Attacker
 * and the other the Defender (466.2.c.1–2); a new Showdown gives the Attacker
 * Focus (466.2.c.1.a), an ongoing one keeps it where it is (466.2.c.1.b, the
 * passes made before the Combat are cleared); the
 * units there gain their controller's designation (466.2.c.3); then the
 * triggers of the designations (466.2.d).
 */
function openCombat(draft: Draft<GameState>, battlefield: CardInstanceId, ctx: CombatContext) {
  const bf = battlefieldOf(draft, battlefield);
  const attacker = bf.contestedBy;
  if (attacker === null) {
    throw new InternalEngineError(`A Combat at ${battlefield}, which is not Contested`);
  }
  const defender = opponentOf(attacker);
  bf.staged.combat = false;
  bf.staged.showdown = false;
  const combat: CombatState = { attacker, defender, designations: {}, step: "showdown" };
  const existing = draft.showdown;
  const opensShowdown = existing === null;
  if (existing === null) {
    draft.showdown = {
      battlefield,
      kind: "combat",
      focus: attacker,
      focusPasses: [],
      combat,
      united: unitedSeatsAt(draft, battlefield),
    };
    ctx.events.push({ kind: "showdownStarted", battlefield, focus: attacker });
  } else {
    if (existing.battlefield !== battlefield || existing.kind !== "nonCombat") {
      throw new InternalEngineError(`Cannot turn the Showdown at ${existing.battlefield}`);
    }
    existing.kind = "combat";
    existing.combat = combat;
    // Focus stays where it is (466.2.c.1.b), but passes made before the Combat
    // existed do not count toward closing the Combat Showdown (347.2.a).
    existing.focusPasses = [];
  }
  ctx.events.push({ kind: "combatStarted", battlefield, attacker, defender });

  const rules = ctx.rules.combat;
  rules.start(draft, battlefield, ctx);
  if (opensShowdown) ctx.rules.showdown.start(draft, battlefield, ctx);
  // A start of combat effect may have ended the Combat; designate only in an ongoing one.
  if (draft.showdown?.battlefield !== battlefield || draft.showdown.combat === null) return;
  combatDesignations(draft);
  rules.designated(draft, battlefield, ctx);
}

/* ---------------------------------------------------------------- */
/*  The Combat Showdown closes (348.1)                              */
/* ---------------------------------------------------------------- */

/**
 * 348.1: every player passed Focus in the Combat Showdown; it closes (nobody
 * holds Focus) and the Combat goes on with the Combat Damage Step (467,
 * `rules.combat.damage`). The caller marks the Cleanup that follows.
 */
export function closeCombatShowdown(draft: Draft<GameState>, ctx: CombatContext): void {
  const showdown = draft.showdown;
  const combat = showdown?.combat ?? null;
  if (showdown === null || combat === null || combat.step !== "showdown") {
    throw new InternalEngineError("No Combat Showdown to close");
  }
  showdown.focus = null;
  combat.step = "damage";
  ctx.rules.combat.damage(draft, showdown.battlefield, ctx);
}

/* ---------------------------------------------------------------- */
/*  Combat Special Cleanup, step 3d (468.1.a.2)                     */
/* ---------------------------------------------------------------- */

/**
 * 468.1.a.2, step 3d: the Attackers at the Combat's battlefield are recalled
 * to their controller's Base (459, 460: not a Move, damage kept) if Defenders
 * are still present there. They lose their designation (323.2.c). The recall
 * is recorded in `CombatState.recalled`, which makes the Combat Result "No
 * Result" (468.3.d).
 */
export function recallAttackers(draft: Draft<GameState>, ctx: CombatContext): boolean {
  const ongoing = ongoingCombat(draft);
  if (ongoing === null) return false;
  const { combat, bf } = ongoing;
  const designations = combat.designations as Record<CardInstanceId, CombatDesignation>;
  const attackers = bf.units.filter((unit) => designations[unit] === "attacker");
  const defenders = bf.units.some((unit) => designations[unit] === "defender");
  if (attackers.length === 0 || !defenders) return false;
  for (const card of attackers) {
    const seat = draft.cards[card]!.controller;
    moveCard(draft, card, { zone: "base", seat });
    // 718.5.c: the Attached cards go with their Top-Most Card.
    moveAttachmentsWith(draft, card);
    delete designations[card];
    ctx.events.push({ kind: "recalled", card, seat });
  }
  combat.recalled = true;
  return true;
}
