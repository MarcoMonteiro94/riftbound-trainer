/**
 * Cleanups and Tasks (318–324, 333–334): the engine's state check.
 *
 * Reducers call `markCleanup` at the triggers of 319; that queues a Cleanup in
 * `GameState.pendingTasks`. After every reducer, `applyIntent` calls
 * `runTasks`, which empties the queue in order. A Cleanup runs the steps of
 * 323 in order; if any step changed the state, another (normal) Cleanup is
 * queued (322, 324.2), until one changes nothing. While a Chain Item is
 * resolving (`GameState.resolving`), no Cleanup happens: it waits (321).
 *
 * Each step is a function `(draft, ctx) => changed`. The Showdown steps (6
 * and 9) live in `showdown.ts`, the Combat ones (2, 7, 10 and the Combat
 * Special Cleanup's 3d) in `combat.ts`. The other Tasks of the Resolution
 * Step (468.2–468.7) are run by `combat-resolution.ts`. They live in exported objects (`CLEANUP_STEPS`,
 * `ENDING_CLEANUP_STEPS`, `COMBAT_CLEANUP_STEPS`) and are always called through them, so tests can
 * replace a step; nothing outside the engine and its tests should patch them.
 *
 * When the game ends (step 1, victory), nothing else happens (196): the
 * Cleanup stops at that step, no further one is queued and the remaining
 * Tasks are discarded.
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { combatDesignations, recallAttackers, stageCombats, startCombat } from "./combat";
import { runCombatTask } from "./combat-resolution";
import { healUnits as heal, isOnBoard, killUnits } from "./damage";
import { orderSimultaneousDeaths } from "./replacement";
import { pushCarriedTrigger } from "./dsl/reflexive";
import { expireDelayed } from "./dsl/delayed";
import { InternalEngineError } from "./errors";
import {
  expireThisTurnEffects as expireThisTurn,
  getMight,
  removeEffectsOffBoard,
  sourceOnBoard,
} from "./layers";
import { hasKeyword } from "./keywords";
import { victoryWinner, winGame } from "./points";
import { anyDamageLethal } from "./restrictions";
import { emptyRunePools as emptyAllRunePools } from "./runes";
import { stageShowdowns, startShowdown } from "./showdown";
import type {
  BattlefieldState,
  CardDefinitionMap,
  CardInstanceId,
  CleanupReason,
  DamageInfo,
  GameEvent,
  GameState,
  Seat,
  SpecialCleanup,
} from "./types";
import { facedownCardsOf, locateCard, moveAttachmentsWith, moveCard } from "./zones";
import { isUnitLike } from "./types";
import { trashZoneFor } from "./trash";

/**
 * How many Cleanups one `runTasks` call may run. The rules set no limit (322);
 * this only turns a Cleanup that never stabilizes (an engine bug) into an
 * error instead of a hang.
 */
export const MAX_CLEANUP_ITERATIONS = 100;

export interface CleanupContext {
  readonly defs: CardDefinitionMap;
  /** Where steps push the events they produce. */
  readonly events: GameEvent[];
  /** The rules of this call (hooks, decision and replacement kinds). */
  readonly rules: EngineRules;
  /** The Special Cleanup being run, set by `cleanup` for its steps (324). */
  readonly special?: SpecialCleanup;
}

/** One Cleanup step. Returns whether it changed the game state. */
export type CleanupStep = (draft: Draft<GameState>, ctx: CleanupContext) => boolean;

export interface MarkCleanupOptions {
  readonly special?: SpecialCleanup;
}

/**
 * Make a Cleanup an Outstanding Task (319). A normal Cleanup joins the last
 * queued task when that one is a normal Cleanup too, adding `reason` to its
 * reasons, so the queue order is kept; a Special Cleanup is always its own
 * task. Safe to call during a resolution: it only queues (321.1).
 */
export function markCleanup(
  draft: Draft<GameState>,
  reason: CleanupReason,
  options: MarkCleanupOptions = {},
): void {
  const special = options.special ?? null;
  if (special === null) {
    const queued = draft.pendingTasks.at(-1);
    if (queued?.kind === "cleanup" && queued.special === null) {
      if (!queued.reasons.includes(reason)) queued.reasons.push(reason);
      return;
    }
  }
  draft.pendingTasks.push({ kind: "cleanup", special, reasons: [reason] });
}

export interface RunTasksContext {
  readonly defs: CardDefinitionMap;
  /** The rules of this call (hooks, decision and replacement kinds). */
  readonly rules: EngineRules;
}

/**
 * Handle the Outstanding Tasks in order until none is left (333–334), and
 * return the events they produced. Does nothing while a Chain Item is
 * resolving (321), stops at a pending decision (412) and stops for good when
 * the game ends (196), discarding the Tasks left. A Task of the Resolution
 * Step waits while an item on the chain is Pending or a trigger waits to go
 * on it, so the caller puts it there and FEPR finalizes it first (468.2, 468.4, 468.6 reminders). Throws
 * `InternalEngineError` past `MAX_CLEANUP_ITERATIONS`.
 */
export function runTasks(draft: Draft<GameState>, { defs, rules }: RunTasksContext): GameEvent[] {
  const events: GameEvent[] = [];
  let iterations = 0;
  // 333–335: a pending decision is part of the Task that asked; nothing else
  // runs until it is answered (`decide` calls this again).
  while (
    draft.status.kind !== "finished" &&
    !draft.resolving &&
    draft.pendingDecision === null &&
    draft.pendingTasks.length > 0
  ) {
    const next = draft.pendingTasks[0]!;
    if (
      next.kind === "combat" &&
      (draft.pendingTriggers.length > 0 ||
        draft.chain.items.some((item) => item.status === "pending"))
    ) {
      break;
    }
    const task = draft.pendingTasks.shift()!;
    iterations += 1;
    if (iterations > MAX_CLEANUP_ITERATIONS) {
      const what =
        task.kind === "cleanup" ? `reasons: ${task.reasons.join(", ")}` : `combat ${task.step}`;
      throw new InternalEngineError(
        `Tasks did not settle after ${MAX_CLEANUP_ITERATIONS} iterations (next ${what})`,
      );
    }
    if (task.kind === "combat") {
      runCombatTask(draft, task, { defs, events, rules });
      continue;
    }
    events.push({ kind: "cleanup", special: task.special, reasons: [...task.reasons] });
    cleanup(draft, { defs, events, rules }, { special: task.special ?? undefined });
  }
  // 196: nothing happens after the end of the game.
  if (draft.status.kind === "finished") draft.pendingTasks = [];
  return events;
}

export interface CleanupOptions {
  readonly special?: SpecialCleanup;
}

/**
 * Run one Cleanup: the steps of 323 in order, with the extra steps of a
 * Special Cleanup inserted where its rule says (324.1). If any step changed
 * the state, a normal Cleanup runs right after this one, ahead of the other
 * queued tasks (322, 324.2). A step that ends the game stops the Cleanup
 * there and queues nothing (196). Returns whether it changed.
 */
export function cleanup(
  draft: Draft<GameState>,
  ctx: CleanupContext,
  options: CleanupOptions = {},
): boolean {
  let changed = false;
  const stepCtx: CleanupContext =
    options.special === undefined ? ctx : { ...ctx, special: options.special };
  for (const step of stepsFor(options.special)) {
    if (step(draft, stepCtx)) changed = true;
    // 196: the game is over; the steps after this one do not run.
    if (draft.status.kind === "finished") return true;
    // A step asked a player to choose: this Cleanup stops here and a new one
    // runs after the answer, as after any change (322).
    if (draft.pendingDecision !== null) {
      changed = true;
      break;
    }
  }
  if (changed) {
    const next = draft.pendingTasks[0];
    if (next?.kind === "cleanup" && next.special === null) {
      if (!next.reasons.includes("cleanupChanged")) next.reasons.push("cleanupChanged");
    } else {
      draft.pendingTasks.unshift({ kind: "cleanup", special: null, reasons: ["cleanupChanged"] });
    }
  }
  return changed;
}

/** The step functions of one Cleanup, in order, read from the step objects at call time. */
function stepsFor(special: SpecialCleanup | undefined): CleanupStep[] {
  const s = CLEANUP_STEPS;
  const inserted: Record<SpecialCleanup, CleanupStep[]> = {
    ending: [
      ENDING_CLEANUP_STEPS.healUnits,
      ENDING_CLEANUP_STEPS.expireThisTurnEffects,
      ENDING_CLEANUP_STEPS.emptyRunePools,
    ],
    combat: [COMBAT_CLEANUP_STEPS.healUnits, COMBAT_CLEANUP_STEPS.recallAttackers],
  };
  const extra = special === undefined ? [] : inserted[special];
  return [
    s.victory,
    s.combatDesignations,
    s.killLethalDamage,
    ...extra,
    s.removeStaleEffects,
    s.battlefieldControl,
    s.recallAndRemoveHidden,
    s.stageShowdowns,
    s.stageCombats,
    s.removeContested,
    s.startShowdown,
    s.startCombat,
  ];
}

/* ---------------------------------------------------------------- */
/*  Might                                                           */
/* ---------------------------------------------------------------- */

/**
 * 142.4.b: lethal damage is a non-zero amount greater than or equal to the
 * unit's Might: its real Effective Might, even when negative (143.2.c talks of
 * references and Combat, not of this check; since lethal damage is non-zero
 * the result is the same as reading 0).
 */
export function hasLethalDamage(
  state: GameState,
  { defs, rules }: Pick<CleanupContext, "defs" | "rules">,
  id: CardInstanceId,
): boolean {
  const damage = state.cards[id]!.damage;
  if (damage <= 0) return false;
  if (anyDamageLethal(state, defs, id, rules.effectProviders)) return true;
  return damage >= getMight(state, defs, id, rules.effectProviders);
}

/** Units on the board, in a fixed order: each Base by seat, then each battlefield. */
function unitsOnBoard(state: GameState, defs: CardDefinitionMap): CardInstanceId[] {
  const seats = Object.keys(state.players).sort() as Seat[];
  const ids = [
    ...seats.flatMap((seat) => state.players[seat].base),
    ...state.battlefields.flatMap((bf) => bf.units),
  ];
  return ids.filter((id) => {
    const defId = state.cards[id]!.defId;
    if (!Object.hasOwn(defs, defId)) {
      throw new InternalEngineError(`No definition ${defId} for card ${id} on the board`);
    }
    return isUnitLike(state, defs[defId], id);
  });
}

/* ---------------------------------------------------------------- */
/*  Steps of a normal Cleanup (323)                                 */
/* ---------------------------------------------------------------- */

/**
 * 323.1, step 1 (474): a player with points at or above the Victory Score and
 * more points than every opponent wins; the game ends here (196). A tie at
 * the top wins nothing.
 */
function victory(draft: Draft<GameState>, { events, defs, rules }: CleanupContext): boolean {
  const winner = victoryWinner(draft as GameState, defs, rules.effectProviders);
  if (winner === null) return false;
  events.push(winGame(draft, winner, "victory"));
  return true;
}

interface LethalKill {
  readonly unit: CardInstanceId;
  readonly damage: DamageInfo | null;
  /** The unit went to the Trash by this kill, not replaced (370.1.a.1). */
  readonly died: boolean;
}

/**
 * 323.4, step 3a: every unit with lethal damage (142.4.b) is killed (429.2)
 * through `killUnits`, into its owner's Trash (124: a new object). All lethal
 * units are found first and then killed, so the order of kills does not
 * change which units die. Each kill is attributed to the source of the last
 * damage marked on the unit (429.5.c). In the Combat Cleanup, Combat damage
 * from more than one unit is attributed to all of its sources, the opposing
 * units (429.5.c.2, 418.6.c.1): `attributedTo` is the first and
 * `attributedToAll` lists them.
 */
function killLethalDamage(draft: Draft<GameState>, ctx: CleanupContext): boolean {
  const { defs, events, rules } = ctx;
  const state = draft as GameState;
  const lethal = unitsOnBoard(state, defs).filter((id) => hasLethalDamage(state, ctx, id));
  // #1414: named and controlled before the first kill, so repeated names stay "#1", "#2".
  const group = lethal.flatMap((id) => {
    const card = state.cards[id]!;
    const name = defs[card.defId]?.name;
    return name === undefined ? [] : [{ id, name, controller: card.controller }];
  });
  let changed = false;
  const kills: LethalKill[] = [];
  for (const unit of orderSimultaneousDeaths(draft, lethal, { rules, defs, events }, "lethal")) {
    // An earlier kill (a replacement, a death hook) may have moved it already.
    if (!isOnBoard(draft, unit)) continue;
    const last = draft.cards[unit]!.lastDamage;
    const damage =
      last === null
        ? null
        : { ...last, ...(last.sources === undefined ? {} : { sources: [...last.sources] }) };
    const attributedTo = last?.source ?? null;
    const plural =
      ctx.special === "combat" &&
      last?.combat === true &&
      last.sources !== undefined &&
      last.sources.length > 1;
    const executed = killUnits(
      draft,
      [unit],
      {
        cause: "lethal",
        attributedTo,
        rules,
        defs,
        group,
        ...(last?.responsible === undefined ? {} : { attributedBy: last.responsible }),
        ...(last?.sourceType === undefined ? {} : { attributedSourceType: last.sourceType }),
        ...(plural ? { attributedToAll: [...last.sources!] } : {}),
      },
      events,
    );
    const died = executed.some(
      ({ event, cards }) => event.kind === "kill" && event.unit === unit && cards.length > 0,
    );
    kills.push({ unit, damage, died });
    // A kill replaced by something that changed nothing is no change (322):
    // otherwise a "recall instead" on a unit in its Base would loop.
    if (executed.some(({ cards }) => cards.length > 0)) changed = true;
  }
  resolvePendingKillTriggers(draft, kills);
  return changed;
}

/** The damage attribution of a kill matches the Deal's (#1422, 429.5.c). */
function sameDamage(a: DamageInfo, b: DamageInfo): boolean {
  return (
    a.source === b.source &&
    a.responsible === b.responsible &&
    (a.sourceType ?? null) === (b.sourceType ?? null) &&
    a.combat === b.combat
  );
}

/**
 * #1422: decide the pending "If this kills it" Reflexive Triggers (388.2,
 * 388.3) after the Cleanup killed the lethal units: the trigger enters the
 * Chain only when its unit actually died by that damage. A death replaced
 * (Sett - The Boss, Unlicensed Armory, Guardian Angel) or a unit that no
 * longer has lethal damage drops the watch without creating anything.
 */
function resolvePendingKillTriggers(draft: Draft<GameState>, kills: readonly LethalKill[]): void {
  const watches = draft.pendingKillTriggers;
  if (watches === undefined || watches.length === 0) return;
  for (const watch of watches) {
    const kill = kills.find((candidate) => candidate.unit === watch.unit);
    if (kill === undefined || !kill.died || kill.damage === null) continue;
    if (!sameDamage(kill.damage, watch.damage)) continue;
    const times = watch.times ?? 1;
    for (let i = 0; i < times; i += 1) {
      // 389.1–389.2: the Pending items are created on the Chain in order, as
      // the Reflexive Trigger's condition is met (before other triggers of the
      // same death, as when it was created during the resolution).
      pushCarriedTrigger(draft, {
        controller: watch.controller,
        source: watch.sourceId,
        defId: watch.defId,
        step: watch.reflexive.step,
        may: watch.reflexive.may === true,
        bindings: watch.reflexive.bindings,
        ...(watch.reflexive.sourceType === undefined
          ? {}
          : { sourceType: watch.reflexive.sourceType }),
        ...(watch.reflexive.eventBattlefield === undefined
          ? {}
          : { eventBattlefield: watch.reflexive.eventBattlefield }),
      });
    }
  }
  delete draft.pendingKillTriggers;
}

/**
 * After step 3a and the extra steps of a Special Cleanup: a stored effect
 * whose target left the board goes; the new object (124) is not affected.
 * Not a numbered step: it only keeps `GameState.effects` free of dead targets.
 */
function removeStaleEffects(draft: Draft<GameState>, { events }: CleanupContext): boolean {
  // A gear that stops being a unit gear goes back to the battlefield's gear slot.
  for (const effect of draft.effects) {
    if (effect.op.kind !== "unitGear" || typeof effect.target !== "string") continue;
    const target = effect.target as CardInstanceId;
    if (
      isOnBoard(draft as GameState, target) &&
      sourceOnBoard(draft as GameState, effect.sourceId)
    ) {
      continue;
    }
    const where = locateCard(draft as GameState, target);
    if (where?.zone === "battlefield" && where.slot === "units") {
      moveCard(draft, target, {
        zone: "battlefield",
        battlefield: where.battlefield,
        slot: "gear",
      });
    }
  }
  // A legend borrowed by Neeko returns to the side legends when Neeko leaves or it leaves the Legend Zone.
  const borrowed = draft.effects.filter((effect) => {
    if (effect.op.kind !== "borrowedLegend" || typeof effect.target !== "string") return false;
    const target = effect.target as CardInstanceId;
    const where = locateCard(draft as GameState, target);
    return where?.zone !== "legendZone" || !sourceOnBoard(draft as GameState, effect.sourceId);
  });
  if (borrowed.length > 0) {
    for (const effect of borrowed) {
      const target = effect.target as CardInstanceId;
      if (Object.hasOwn(draft.cards, target)) {
        const owner = draft.cards[target]!.owner;
        moveCard(draft, target, { zone: "sideLegends", seat: owner });
      }
    }
    const ids = new Set(borrowed.map((effect) => effect.id));
    draft.effects = draft.effects.filter((effect) => !ids.has(effect.id));
  }
  return removeEffectsOffBoard(draft, (id) => isOnBoard(draft as GameState, id), events);
}

/** Whether `seat` controls a unit at battlefield `bf`. */
function hasUnitsAt(state: GameState, bf: GameState["battlefields"][number], seat: Seat): boolean {
  return bf.units.some((id) => state.cards[id]!.controller === seat);
}

/**
 * 323.5, step 4 (190.4.c): a player loses control of a battlefield where they
 * control no units, if the turn is in an Open State (309.2: no chain) and no
 * Showdown or Combat is ongoing there (190.4.b).
 */
function battlefieldControl(draft: Draft<GameState>, { events }: CleanupContext): boolean {
  if (draft.chain.items.length > 0) return false;
  let changed = false;
  for (const bf of draft.battlefields) {
    const seat = bf.controller;
    if (seat === null || draft.showdown?.battlefield === bf.card) continue;
    if (hasUnitsAt(draft as GameState, bf, seat)) continue;
    bf.controller = null;
    events.push({ kind: "battlefieldControlLost", battlefield: bf.card, seat });
    changed = true;
  }
  return changed;
}

/**
 * 323.6, step 5: recall (459.1) unattached gear and runes at battlefields (a
 * non-unit with Deploy stays, 830.1.b.3) and the permanents
 * in a Base other than their controller's,
 * to their controller's Base. A recall is not a Move and keeps damage and
 * statuses (460), so the card stays the same object. Then 323.6.a (107.3.d):
 * a Hidden card at a battlefield its controller does not control goes to its
 * owner's Trash.
 */
function recallAndRemoveHidden(
  draft: Draft<GameState>,
  { events, defs, rules }: CleanupContext,
): boolean {
  const recalls: CardInstanceId[] = [];
  for (const bf of draft.battlefields) {
    recalls.push(
      ...bf.gear.filter(
        (id) =>
          draft.cards[id]!.attachedTo === undefined &&
          !hasKeyword(draft as GameState, defs, id, "deploy", rules.effectProviders),
      ),
    );
  }
  const seats = Object.keys(draft.players).sort() as Seat[];
  for (const seat of seats) {
    for (const id of draft.players[seat].base) {
      if (draft.cards[id]!.attachedTo === undefined && draft.cards[id]!.controller !== seat)
        recalls.push(id);
    }
  }
  for (const card of recalls) {
    const seat = draft.cards[card]!.controller;
    moveCard(draft, card, { zone: "base", seat });
    // 718.5.c: the Attached cards go with their Top-Most Card.
    moveAttachmentsWith(draft, card);
    events.push({ kind: "recalled", card, seat });
  }

  let hiddenRemoved = false;
  for (const bf of draft.battlefields) {
    if (removeForeignHidden(draft, bf, events, { defs, rules })) hiddenRemoved = true;
  }
  return recalls.length > 0 || hiddenRemoved;
}

/**
 * 323.6.a, 468.5.c (107.3.d): the Hidden card at `bf`, if its controller does
 * not control `bf`, goes to its owner's Trash. Returns whether one went.
 */
export function removeForeignHidden(
  draft: Draft<GameState>,
  bf: Draft<BattlefieldState>,
  events: GameEvent[],
  context?: Pick<CleanupContext, "defs" | "rules">,
): boolean {
  const hidden = facedownCardsOf(bf);
  let removed = false;
  for (const id of hidden) {
    const card = draft.cards[id];
    if (card === undefined || bf.controller === card.controller) continue;
    const { owner } = card;
    const zone =
      context === undefined
        ? "trash"
        : trashZoneFor(draft as GameState, context.defs, context.rules.effectProviders, owner);
    const trashId = moveCard(draft, id, { zone, seat: owner }, { events });
    events.push({ kind: "hiddenRemoved", battlefield: bf.card, owner, trashId });
    removed = true;
  }
  return removed;
}

/**
 * 323.10, step 8 (190.3.b.1): remove Contested from each battlefield where
 * the player who applied it controls no units and no Showdown or Combat is
 * ongoing. 323.10.a: if that removal leaves units at the battlefield whose
 * controller does not control it, that controller applies Contested again
 * (the first such unit in the battlefield's order, so the result is fixed).
 */
function removeContested(draft: Draft<GameState>): boolean {
  let changed = false;
  for (const bf of draft.battlefields) {
    const applier = bf.contestedBy;
    if (applier === null || draft.showdown?.battlefield === bf.card) continue;
    if (hasUnitsAt(draft as GameState, bf, applier)) continue;
    bf.contestedBy = null;
    changed = true;
    const challenger = bf.units
      .map((id) => draft.cards[id]!.controller)
      .find((seat) => seat !== bf.controller);
    if (challenger !== undefined) bf.contestedBy = challenger;
  }
  return changed;
}

/** The steps of a normal Cleanup (323), called in this order. */
export const CLEANUP_STEPS = {
  victory,
  /** 323.2, step 2 (`combat.ts`). */
  combatDesignations: (draft: Draft<GameState>, { events }: CleanupContext) =>
    combatDesignations(draft, events),
  killLethalDamage,
  removeStaleEffects,
  battlefieldControl,
  recallAndRemoveHidden,
  /** 323.7, step 6 (`showdown.ts`). */
  stageShowdowns,
  /** 323.8–323.9, steps 7 and 7a (`combat.ts`). */
  stageCombats,
  removeContested,
  /** 323.11, step 9 (`showdown.ts`). */
  startShowdown,
  /** 323.12–323.13, steps 10 and 10a (`combat.ts`). */
  startCombat,
} satisfies Record<string, CleanupStep>;

/* ---------------------------------------------------------------- */
/*  Extra steps of the Ending Special Cleanup (317.2)               */
/* ---------------------------------------------------------------- */

/** 317.2.b, step 3c: heal all units (419: their damage goes to 0). */
function healUnits(draft: Draft<GameState>, { defs, events, rules }: CleanupContext): boolean {
  return heal(draft, unitsOnBoard(draft as GameState, defs), events, { defs, rules }).length > 0;
}

/**
 * 317.2.c, step 3d: every "this turn" effect expires (`layers.ts`), with the
 * effects and Delayed Abilities whose span of turns ends with this one
 * (`dsl/delayed.ts`), and Stunned units lose the status (424.1.a.2).
 */
function expireThisTurnEffects(draft: Draft<GameState>, { events }: CleanupContext): boolean {
  const effects = expireThisTurn(draft, events);
  const delayed = expireDelayed(draft);
  let stun = false;
  for (const card of Object.values(draft.cards)) {
    if (card.stunned !== true) continue;
    delete card.stunned;
    stun = true;
  }
  return effects || delayed || stun;
}

/** 317.2.d, step 3e: each Rune Pool empties; unspent Energy and Power are lost (167). */
function emptyRunePools(draft: Draft<GameState>): boolean {
  const changed = Object.values(draft.runePools).some(
    (pool) =>
      pool.energy !== 0 ||
      pool.universal !== 0 ||
      (pool.restricted?.length ?? 0) > 0 ||
      Object.values(pool.power).some((amount) => amount !== 0),
  );
  if (changed) emptyAllRunePools(draft);
  return changed;
}

/** The steps the Ending Special Cleanup inserts after 3a, in this order. */
export const ENDING_CLEANUP_STEPS = {
  healUnits,
  expireThisTurnEffects,
  emptyRunePools,
} satisfies Record<string, CleanupStep>;

/* ---------------------------------------------------------------- */
/*  Extra steps of the Combat Special Cleanup (468.1.a)             */
/* ---------------------------------------------------------------- */

/** The steps the Combat Special Cleanup inserts after 3a (468.1.a), in this order. */
export const COMBAT_CLEANUP_STEPS = {
  /** 468.1.a.1, step 3c: heal all units. */
  healUnits,
  /** 468.1.a.2, step 3d (`combat.ts`). */
  recallAttackers,
} satisfies Record<string, CleanupStep>;
