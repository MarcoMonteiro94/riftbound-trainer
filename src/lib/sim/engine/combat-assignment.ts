/**
 * Combat damage assignment (467.2) as pure functions over numbers.
 *
 * No `GameState` here: the Combat Damage Step turns units into
 * `AssignmentTarget`s (lethal still owed, priority) and these functions decide
 * which assignments are legal. Replacements and Prevent that apply to the
 * assignment (467.2.c.5) come in already folded into `lethalRemaining`.
 *
 * The model, straight from the rules: the assigning player picks an order that
 * respects priority (any order inside one priority, 467.2.c.7), gives each unit
 * its full lethal before the next gets anything (467.2.c.3) and never more than
 * lethal (467.2.c.4). Once every unit that can be dealt damage has lethal, the
 * rest may go to any unit. A unit that can't be dealt damage is outside the
 * lethal obligation (467.2.c.10); it only takes part in that leftover.
 *
 * Open rule question: a strict reading of 467.2.c.4 ("unless no further units
 * remain") would put all leftover on the last unit of the chosen order. The
 * issue asks for leftover to go to any unit, which is what this module does.
 */

import { InternalEngineError } from "./errors";

export interface AssignmentTarget {
  readonly id: string;
  /**
   * Damage still needed for lethal: Might minus marked damage, at least 1
   * (142.4.b). `null` when the unit can't be dealt damage (467.2.c.10).
   */
  readonly lethalRemaining: number | null;
  /** Assignment order: lower first (Tank, Backline). Equal = any order. */
  readonly priority: number;
}

export type Assignment = Readonly<Record<string, number>>;

export type AssignmentViolation =
  /** An id that is not one of the targets. */
  | "unknown-target"
  /** A negative or non-integer amount. */
  | "invalid-amount"
  /** The amounts don't add up to the total (467.2.c). */
  | "sum-mismatch"
  /** More than one unit got some damage short of lethal (467.2.c.3). */
  | "lethal-first"
  /** A unit got more than lethal while another still lacks it (467.2.c.4). */
  | "over-lethal"
  /** A unit that can't be dealt damage took damage owed to others (467.2.c.10). */
  | "immune-before-lethal"
  /** A later-priority unit got damage before an earlier one had lethal (467.2.c.6). */
  | "priority";

export type AssignmentCheck =
  { readonly ok: true } | { readonly ok: false; readonly reason: AssignmentViolation };

/** Sum of Might for combat (467.2.a–b); negative Might counts as 0 (143.2.c). */
export function sumCombatMight(mights: readonly number[]): number {
  return mights.reduce((sum, might) => sum + Math.max(0, might), 0);
}

function validate(total: number, targets: readonly AssignmentTarget[]): void {
  if (!Number.isInteger(total) || total < 0) {
    throw new InternalEngineError(
      `combat assignment: total must be a non-negative integer, got ${total}`,
    );
  }
  const seen = new Set<string>();
  for (const t of targets) {
    if (seen.has(t.id))
      throw new InternalEngineError(`combat assignment: duplicate target ${t.id}`);
    seen.add(t.id);
    if (
      t.lethalRemaining !== null &&
      (!Number.isInteger(t.lethalRemaining) || t.lethalRemaining < 1)
    ) {
      throw new InternalEngineError(
        `combat assignment: lethalRemaining of ${t.id} must be a positive integer or null, got ${t.lethalRemaining}`,
      );
    }
    if (!Number.isFinite(t.priority)) {
      throw new InternalEngineError(`combat assignment: priority of ${t.id} must be finite`);
    }
  }
}

/** Targets by priority, keeping the given order inside one priority. */
function inOrder(targets: readonly AssignmentTarget[]): AssignmentTarget[] {
  return targets
    .map((target, index) => ({ target, index }))
    .sort((x, y) => x.target.priority - y.target.priority || x.index - y.index)
    .map(({ target }) => target);
}

/** Total lethal owed by the units that can be dealt damage. */
function lethalOwed(targets: readonly AssignmentTarget[]): number {
  return targets.reduce((sum, t) => sum + (t.lethalRemaining ?? 0), 0);
}

type Damageable = AssignmentTarget & { readonly lethalRemaining: number };

const canBeDealtDamage = (t: AssignmentTarget): t is Damageable => t.lethalRemaining !== null;

const fail = (reason: AssignmentViolation): AssignmentCheck => ({ ok: false, reason });

/**
 * Whether `assignment` is a legal way to assign `total` combat damage among
 * `targets` (467.2.c.3, c.4, c.6–c.7 as generic priority, c.10). Ids left out
 * of `assignment` get 0. With no targets only the empty assignment is legal:
 * there is nobody to assign the damage to.
 */
export function isLegalAssignment(
  total: number,
  targets: readonly AssignmentTarget[],
  assignment: Assignment,
): AssignmentCheck {
  validate(total, targets);
  const byId = new Map(targets.map((t) => [t.id, t]));
  let sum = 0;
  for (const [id, amount] of Object.entries(assignment)) {
    if (!byId.has(id)) return fail("unknown-target");
    if (!Number.isInteger(amount) || amount < 0) return fail("invalid-amount");
    sum += amount;
  }
  if (targets.length === 0) return { ok: true };
  if (sum !== total) return fail("sum-mismatch");

  const amountOf = (t: AssignmentTarget) => assignment[t.id] ?? 0;
  const damageable = targets.filter(canBeDealtDamage);
  const immuneTookDamage = targets.some((t) => t.lethalRemaining === null && amountOf(t) > 0);

  if (total >= lethalOwed(targets)) {
    // Enough for everyone: each damageable unit needs its lethal, the rest is free.
    if (damageable.every((t) => amountOf(t) >= t.lethalRemaining)) return { ok: true };
    return fail(immuneTookDamage ? "immune-before-lethal" : "over-lethal");
  }

  // Not enough for everyone: no leftover, so nothing past lethal and nothing
  // to immune units; at most one unit short of lethal can have damage.
  if (immuneTookDamage) return fail("immune-before-lethal");
  if (damageable.some((t) => amountOf(t) > t.lethalRemaining)) return fail("over-lethal");
  const partials = damageable.filter((t) => amountOf(t) > 0 && amountOf(t) < t.lethalRemaining);
  if (partials.length > 1) return fail("lethal-first");

  // A unit without lethal ends the sequence, so no unit of a later priority
  // may have damage.
  const damaged = damageable.filter((t) => amountOf(t) > 0);
  if (damaged.length === 0) return { ok: true };
  const maxDamagedPriority = Math.max(...damaged.map((t) => t.priority));
  const shortOfLethal = damageable.filter((t) => amountOf(t) < t.lethalRemaining);
  if (shortOfLethal.some((t) => t.priority < maxDamagedPriority)) return fail("priority");
  return { ok: true };
}

/**
 * One legal assignment, chosen deterministically: lethal in priority order
 * (given order inside one priority), leftover on the last unit that can be
 * dealt damage, or on the first target when none can. Zero entries are left
 * out. For auto-assigning a forced choice and for bots.
 */
export function canonicalAssignment(
  total: number,
  targets: readonly AssignmentTarget[],
): Record<string, number> {
  validate(total, targets);
  return concentrated(total, inOrder(targets));
}

/**
 * Whether exactly one assignment is legal, so the player has nothing to
 * decide. True with one target, with no damage, when damage runs out exactly
 * at a priority boundary or inside a priority that has one damageable unit,
 * and when it covers every lethal with nothing left over.
 */
export function hasSingleLegalAssignment(
  total: number,
  targets: readonly AssignmentTarget[],
): boolean {
  validate(total, targets);
  if (targets.length <= 1 || total === 0) return true;

  const owed = lethalOwed(targets);
  // Leftover can go to any target: one way only if there is none.
  if (total >= owed) return total === owed;

  let left = total;
  const ordered = inOrder(targets).filter((t) => t.lethalRemaining !== null);
  for (let i = 0; i < ordered.length && left > 0;) {
    const priority = ordered[i]!.priority;
    const group: AssignmentTarget[] = [];
    while (i < ordered.length && ordered[i]!.priority === priority) group.push(ordered[i++]!);
    const groupOwed = lethalOwed(group);
    if (left >= groupOwed) {
      left -= groupOwed;
      continue;
    }
    // Damage runs out inside this priority: any of its units could be first.
    return group.length === 1;
  }
  return true;
}

/** The most assignments `assignmentCandidates` offers. */
export const MAX_ASSIGNMENT_CANDIDATES = 8;

/** Orders `assignmentCandidates` looks at before it stops, a bound on its work. */
const MAX_ORDERS_EXAMINED = 5040;

/**
 * Lethal in the order given (no reordering by priority), leftover on the last
 * unit that can be dealt damage, or on the first target when none can.
 */
function concentrated(total: number, ordered: readonly AssignmentTarget[]): Record<string, number> {
  const result: Record<string, number> = {};
  if (ordered.length === 0 || total === 0) return result;
  let left = total;
  let last: AssignmentTarget | undefined;
  for (const t of ordered) {
    if (t.lethalRemaining === null || left === 0) continue;
    const give = Math.min(left, t.lethalRemaining);
    result[t.id] = give;
    left -= give;
    last = t;
  }
  if (left > 0) {
    const sink = last ?? ordered[0]!;
    result[sink.id] = (result[sink.id] ?? 0) + left;
  }
  return result;
}

/** The units of `remaining` that may come next: those of the lowest priority, in order. */
function nextInOrder(remaining: readonly Damageable[]): Damageable[] {
  const lowest = Math.min(...remaining.map((t) => t.priority));
  return remaining.filter((t) => t.priority === lowest);
}

/**
 * The orders in which `left` damage reaches units of `remaining`, each cut
 * where the damage runs out (the rest of the order changes nothing).
 */
function* damageOrders(remaining: readonly Damageable[], left: number): Generator<Damageable[]> {
  if (left === 0 || remaining.length === 0) {
    yield [];
    return;
  }
  for (const next of nextInOrder(remaining)) {
    const rest = remaining.filter((t) => t !== next);
    const after = left - Math.min(left, next.lethalRemaining);
    for (const tail of damageOrders(rest, after)) yield [next, ...tail];
  }
}

/**
 * A deterministic sample of the legal assignments, for `legalIntents` and
 * bots: `canonicalAssignment` first. When the damage covers every lethal, the
 * leftover then goes to each other unit in turn; otherwise lethal is
 * concentrated in other orders that respect priority (any order inside one
 * priority, 467.2.c.7), taking turns on which unit gets damage first, so the
 * sample varies who dies. Distinct, at most `limit`
 * (`MAX_ASSIGNMENT_CANDIDATES`), and every one legal (`isLegalAssignment`).
 */
export function assignmentCandidates(
  total: number,
  targets: readonly AssignmentTarget[],
  limit: number = MAX_ASSIGNMENT_CANDIDATES,
): Record<string, number>[] {
  const canonical = canonicalAssignment(total, targets);
  const result: Record<string, number>[] = [canonical];
  const key = (assignment: Assignment) =>
    JSON.stringify(Object.entries(assignment).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const seen = new Set([key(canonical)]);
  const offer = (candidate: Record<string, number>) => {
    const id = key(candidate);
    if (seen.has(id) || !isLegalAssignment(total, targets, candidate).ok) return;
    seen.add(id);
    result.push(candidate);
  };

  const damageable = inOrder(targets).filter(canBeDealtDamage);
  const owed = lethalOwed(targets);
  if (total >= owed) {
    // Every lethal is covered: only where the leftover goes changes.
    for (const sink of damageable) {
      if (result.length >= limit || total === owed) break;
      const candidate = Object.fromEntries(damageable.map((t) => [t.id, t.lethalRemaining]));
      candidate[sink.id] = candidate[sink.id]! + total - owed;
      offer(candidate);
    }
    return result;
  }

  // One stream of orders per unit that may be first, taken in turns.
  const streams = nextInOrder(damageable).map((first) =>
    (function* () {
      const rest = damageable.filter((t) => t !== first);
      const after = total - Math.min(total, first.lethalRemaining);
      for (const tail of damageOrders(rest, after)) yield [first, ...tail];
    })(),
  );
  let examined = 0;
  while (streams.length > 0 && result.length < limit && examined < MAX_ORDERS_EXAMINED) {
    for (let i = 0; i < streams.length && result.length < limit;) {
      const next = streams[i]!.next();
      if (next.done) {
        streams.splice(i, 1);
        continue;
      }
      examined += 1;
      offer(concentrated(total, next.value));
      i += 1;
    }
  }
  return result;
}
