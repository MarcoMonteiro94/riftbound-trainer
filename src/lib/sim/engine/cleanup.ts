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
 * Each step is a function `(draft, ctx) => changed`. The steps that need
 * Combat, Showdowns, battlefield control or victory are named no-ops here,
 * filled by later issues. They live in exported objects (`CLEANUP_STEPS`,
 * `ENDING_CLEANUP_STEPS`) and are always called through them, so tests can
 * replace a step; nothing outside the engine and its tests should patch them.
 */

import type { Draft } from "immer";
import { InternalEngineError } from "./errors";
import { emptyRunePools as emptyAllRunePools } from "./runes";
import type {
  CardDefinitionMap,
  CardInstanceId,
  CleanupReason,
  GameEvent,
  GameState,
  Seat,
  SpecialCleanup,
} from "./types";
import { moveCard } from "./zones";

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
}

/**
 * Handle the Outstanding Tasks in order until none is left (333–334), and
 * return the events they produced. Does nothing while a Chain Item is
 * resolving (321). Throws `InternalEngineError` past `MAX_CLEANUP_ITERATIONS`.
 */
export function runTasks(draft: Draft<GameState>, { defs }: RunTasksContext): GameEvent[] {
  const events: GameEvent[] = [];
  let iterations = 0;
  while (!draft.resolving && draft.pendingTasks.length > 0) {
    const task = draft.pendingTasks.shift()!;
    iterations += 1;
    if (iterations > MAX_CLEANUP_ITERATIONS) {
      throw new InternalEngineError(
        `Cleanup did not stabilize after ${MAX_CLEANUP_ITERATIONS} iterations ` +
          `(next reasons: ${task.reasons.join(", ")})`,
      );
    }
    events.push({ kind: "cleanup", special: task.special, reasons: [...task.reasons] });
    cleanup(draft, { defs, events }, { special: task.special ?? undefined });
  }
  return events;
}

export interface CleanupOptions {
  readonly special?: SpecialCleanup;
}

/**
 * Run one Cleanup: the steps of 323 in order, with the extra steps of a
 * Special Cleanup inserted where its rule says (324.1). If any step changed
 * the state, a normal Cleanup runs right after this one, ahead of the other
 * queued tasks (322, 324.2). Returns whether it changed.
 */
export function cleanup(
  draft: Draft<GameState>,
  ctx: CleanupContext,
  options: CleanupOptions = {},
): boolean {
  let changed = false;
  for (const step of stepsFor(options.special)) {
    if (step(draft, ctx)) changed = true;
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
  const ending: CleanupStep[] =
    special === "ending"
      ? [
          ENDING_CLEANUP_STEPS.healUnits,
          ENDING_CLEANUP_STEPS.expireThisTurnEffects,
          ENDING_CLEANUP_STEPS.emptyRunePools,
        ]
      : [];
  return [
    s.victory,
    s.combatDesignations,
    s.killLethalDamage,
    ...ending,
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
 * A unit's current Might. Phase 1 reads the printed Might (143.2) of its
 * definition, 0 when it has none; Phase 2 replaces this with the layer
 * resolution of 475.
 */
export function getMight(state: GameState, defs: CardDefinitionMap, id: CardInstanceId): number {
  const instance = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!instance) throw new InternalEngineError(`getMight: unknown card ${id}`);
  const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
  if (!def) throw new InternalEngineError(`getMight: no definition ${instance.defId} for ${id}`);
  return def.might ?? 0;
}

/** 142.4.b: lethal damage is a non-zero amount greater than or equal to the unit's Might. */
function hasLethalDamage(state: GameState, defs: CardDefinitionMap, id: CardInstanceId): boolean {
  const damage = state.cards[id]!.damage;
  return damage > 0 && damage >= getMight(state, defs, id);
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
    return defs[defId]!.type === "unit";
  });
}

/* ---------------------------------------------------------------- */
/*  Steps of a normal Cleanup (323)                                 */
/* ---------------------------------------------------------------- */

/** 323.1, step 1: a player at or above the Victory Score with the most points wins. Phase 2. */
function victory(): boolean {
  return false;
}

/** 323.2, step 2: assign or remove Attacker/Defender during a Combat. Phase 2. */
function combatDesignations(): boolean {
  return false;
}

/**
 * 323.4, step 3a: every unit with lethal damage (142.4.b) is killed and placed
 * in its owner's Trash (124: a new object). All lethal units are found first
 * and then killed, so the order of kills does not change which units die.
 * Read as a Kill (429) for future Deathknell triggers (Phase 3).
 */
function killLethalDamage(draft: Draft<GameState>, { defs, events }: CleanupContext): boolean {
  const state = draft as GameState;
  const lethal = unitsOnBoard(state, defs).filter((id) => hasLethalDamage(state, defs, id));
  for (const unit of lethal) {
    const owner = draft.cards[unit]!.owner;
    const trashId = moveCard(draft, unit, { zone: "trash", seat: owner });
    events.push({ kind: "unitKilled", unit, owner, trashId });
  }
  return lethal.length > 0;
}

/**
 * 323.5, step 4: players lose control of battlefields they do not occupy, in
 * an Open State with no Showdown or Combat there. Battlefields issue.
 */
function battlefieldControl(): boolean {
  return false;
}

/**
 * 323.6, step 5: recall gear and runes at battlefields and permanents in a
 * Base other than their controller's; 323.6.a: trash Hidden cards at
 * battlefields their controller does not control. Battlefields issue.
 */
function recallAndRemoveHidden(): boolean {
  return false;
}

/** 323.7, step 6: stage a Showdown at each Contested battlefield with no Combat. Phase 2. */
function stageShowdowns(): boolean {
  return false;
}

/** 323.8–323.9, steps 7 and 7a: stage (or unstage) a Combat at Contested battlefields. Phase 2. */
function stageCombats(): boolean {
  return false;
}

/** 323.10, step 8: remove Contested where its applier has no units and nothing is ongoing. Battlefields issue. */
function removeContested(): boolean {
  return false;
}

/** 323.11, step 9: in a Neutral Open State, the Turn Player starts a staged Showdown. Phase 2. */
function startShowdown(): boolean {
  return false;
}

/** 323.12–323.13, steps 10 and 10a: start a staged Combat, or turn a Showdown into one. Phase 2. */
function startCombat(): boolean {
  return false;
}

/** The steps of a normal Cleanup (323), called in this order. */
export const CLEANUP_STEPS = {
  victory,
  combatDesignations,
  killLethalDamage,
  battlefieldControl,
  recallAndRemoveHidden,
  stageShowdowns,
  stageCombats,
  removeContested,
  startShowdown,
  startCombat,
} satisfies Record<string, CleanupStep>;

/* ---------------------------------------------------------------- */
/*  Extra steps of the Ending Special Cleanup (317.2)               */
/* ---------------------------------------------------------------- */

/** 317.2.b, step 3c: heal all units (their damage goes to 0). */
function healUnits(draft: Draft<GameState>, { defs }: CleanupContext): boolean {
  let changed = false;
  for (const id of unitsOnBoard(draft as GameState, defs)) {
    const instance = draft.cards[id]!;
    if (instance.damage !== 0) {
      instance.damage = 0;
      changed = true;
    }
  }
  return changed;
}

/**
 * 317.2.c, step 3d: every "this turn" effect expires. No such effect exists
 * before Phase 3; this is the hook it fills.
 */
function expireThisTurnEffects(): boolean {
  return false;
}

/** 317.2.d, step 3e: each Rune Pool empties; unspent Energy and Power are lost (167). */
function emptyRunePools(draft: Draft<GameState>): boolean {
  const changed = Object.values(draft.runePools).some(
    (pool) =>
      pool.energy !== 0 ||
      pool.universal !== 0 ||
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
