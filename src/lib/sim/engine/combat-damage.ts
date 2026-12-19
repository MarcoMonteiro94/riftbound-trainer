/**
 * The Combat Damage Step (467): the default `rules.combat.damage`.
 *
 * When the Combat Showdown closes (348.1) and both Attacking and Defending
 * units remain at the battlefield (467.1), each side sums the current Might
 * of its units (467.2.a–b, negative Might counts as 0, 143.2.c) and, starting
 * with the Attacker (467.2.c), each player assigns that much damage among the
 * other side's units. Assigning is not dealing (467.2.c.1): each assignment
 * is an `assignCombatDamage` decision, checked by the pure validator of
 * `combat-assignment.ts`, and nothing is marked until both exist. Then all of
 * it is dealt at once (467.2.c.1.a, 467.2.d) in one `dealDamage` call, as
 * Combat damage whose sources are the units of the other side (418.6.c.1).
 *
 * Afterwards (467.3) the FEPR is skipped, the Outstanding Tasks are cancelled
 * and the Combat goes to its Resolution Step (`rules.combat.resolution`).
 * When one side has no units left the step deals nothing and goes straight
 * there.
 *
 * Rule reading: the Defender assigns after the Attacker, so the Attacker's
 * assignment is public (`combatDamageAssigned`) before the Defender decides.
 */

import type { Draft } from "immer";
import { z } from "zod";
import { combatRules, type CombatContext, type CombatHook } from "./combat";
import {
  assignmentCandidates,
  canonicalAssignment,
  hasSingleLegalAssignment,
  isLegalAssignment,
  sumCombatMight,
  type Assignment,
  type AssignmentTarget,
} from "./combat-assignment";
import { dealDamage, type DamageHit } from "./damage";
import { requestDecision, type DecisionKind } from "./decisions";
import { InternalEngineError } from "./errors";
import { hasKeyword } from "./keywords";
import { getMight } from "./layers";
import { preventValueOf } from "./replacement";
import { anyDamageKills, hasRestriction, ignoresTank, isAssignedLast } from "./restrictions";
import type {
  CardInstanceId,
  CombatDesignation,
  CombatState,
  DecisionData,
  DecisionOption,
  GameState,
  Seat,
} from "./types";

/** The decision kind of one player's Combat Damage assignment (467.2.c). */
export const ASSIGN_COMBAT_DAMAGE = "assignCombatDamage";

/** The only option of an `assignCombatDamage` decision: what to assign, among whom. */
export interface CombatDamageOption {
  /** The player's summed Might (467.2.a–b). */
  readonly total: number;
  /** The other side's units, in battlefield order. */
  readonly targets: readonly AssignmentTarget[];
}

const targetSchema = z.object({
  id: z.string(),
  lethalRemaining: z.number().int().positive().nullable(),
  priority: z.number(),
});

const optionSchema = z.object({
  total: z.number().int().nonnegative(),
  targets: z.array(targetSchema),
});

const resumeSchema = z.object({
  battlefield: z.string(),
  role: z.enum(["attacker", "defender"]),
  /** The Attacker's assignment, carried into the Defender's decision. */
  attackerAssignment: z.record(z.string(), z.number()).optional(),
});

/** An assignment: unit id → damage. Ids left out get 0. */
const answerSchema = z.record(z.string(), z.number().int().nonnegative());

function optionOf(options: readonly DecisionOption[]): CombatDamageOption {
  const parsed = optionSchema.safeParse(options[0]);
  if (options.length !== 1 || !parsed.success) {
    throw new InternalEngineError(`${ASSIGN_COMBAT_DAMAGE} needs exactly one well-formed option`);
  }
  return parsed.data;
}

/** The units of each designation at the Combat's battlefield, in battlefield order. */
function sides(
  state: GameState,
  battlefield: CardInstanceId,
): Record<CombatDesignation, CardInstanceId[]> {
  const combat = state.showdown?.combat ?? null;
  const bf = state.battlefields.find((candidate) => candidate.card === battlefield);
  if (combat === null || !bf) {
    throw new InternalEngineError(`No Combat at ${battlefield}`);
  }
  const of = (role: CombatDesignation) =>
    bf.units.filter((unit) => combat.designations[unit] === role);
  return { attacker: of("attacker"), defender: of("defender") };
}

function ongoingCombat(draft: Draft<GameState>, battlefield: CardInstanceId): Draft<CombatState> {
  const combat = draft.showdown?.combat ?? null;
  if (combat === null || draft.showdown!.battlefield !== battlefield || combat.step !== "damage") {
    throw new InternalEngineError(`No Combat Damage Step at ${battlefield}`);
  }
  return combat;
}

const opposite = (role: CombatDesignation): CombatDesignation =>
  role === "attacker" ? "defender" : "attacker";

/**
 * 467.1–467.2: the Combat Damage Step at `battlefield`. The Combat is in its
 * `damage` step (`closeCombatShowdown`).
 */
export const combatDamageStep: CombatHook = (draft, battlefield, ctx) => {
  ongoingCombat(draft, battlefield);
  const units = sides(draft as GameState, battlefield);
  // 467.1: no Combat Damage unless both sides still have units there.
  if (units.attacker.length === 0 || units.defender.length === 0) {
    proceedToResolution(draft, battlefield, ctx);
    return;
  }
  askAssignment(draft, battlefield, "attacker", ctx, {});
};

/**
 * 815.1.b, 826.3: Tank is assigned lethal damage before the units without it,
 * Backline after the units without it (467.2.c.6). On a unit with both the two
 * contradict each other against a unit with neither: that pair stays free (like
 * a unit with neither), and the rest of each rule still holds (a unit with only
 * Tank before it, one with only Backline after it). That is the exact set of
 * orders the two rules agree on (#209). Lower first.
 */
function assignmentPriority(
  state: GameState,
  ctx: CombatContext,
  id: CardInstanceId,
  battlefield: CardInstanceId,
  assigningSeat: Seat,
): number {
  const providers = ctx.rules.effectProviders;
  const tank =
    hasKeyword(state, ctx.defs, id, "tank", providers) &&
    !ignoresTank(state, ctx.defs, assigningSeat, battlefield, providers);
  const backline = hasKeyword(state, ctx.defs, id, "backline", providers);
  const last = isAssignedLast(state, ctx.defs, id, providers);
  return (tank ? -1 : 0) + (backline ? 1 : 0) + (last ? 2 : 0);
}

/**
 * 424.1.b: a Stunned unit does not contribute its Might to damage in the
 * Combat Damage Step, so it is not a dealer: its Might is left out of the
 * total (467.2.a–b) and it is not a source of the Combat damage (418.6.c.1).
 * It still needs its full Might to die (424.1.c); the lethal still owed to a
 * stunned unit counts its whole Might.
 */
function combatDealers(
  state: GameState,
  ctx: CombatContext,
  ids: readonly CardInstanceId[],
): CardInstanceId[] {
  const providers = ctx.rules.effectProviders;
  return ids.filter(
    (id) =>
      !hasRestriction(state, ctx.defs, id, "dealCombatDamage", providers) &&
      state.cards[id]?.stunned !== true,
  );
}

/**
 * 467.2.c: `role`'s player assigns the summed Might of their units among the
 * other side's units, each with the damage it still needs for lethal (its
 * Might minus the damage marked on it, at least 1, 142.4.b). With a single
 * legal assignment the engine makes it (`soleAnswer`).
 */
function askAssignment(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  role: CombatDesignation,
  ctx: CombatContext,
  resume: DecisionData,
): void {
  const state = draft as GameState;
  const combat = ongoingCombat(draft, battlefield);
  const seat: Seat = role === "attacker" ? combat.attacker : combat.defender;
  const providers = ctx.rules.effectProviders;
  const units = sides(state, battlefield);
  const might = (id: CardInstanceId) => getMight(state, ctx.defs, id, providers);
  const dealers = combatDealers(state, ctx, units[role]);
  const option: CombatDamageOption = {
    total: sumCombatMight(dealers.map(might)),
    targets: units[opposite(role)].map((id) => {
      // 438.5.a–b: lethal counts what a Prevent will absorb; "all" is never lethal (a unit
      // that cannot be dealt damage, 467.2.c.10).
      const prevented = preventValueOf(state, id);
      const priority = assignmentPriority(state, ctx, id, battlefield, seat);
      if (prevented === "all" || hasRestriction(state, ctx.defs, id, "dealDamage", providers)) {
        return { id, lethalRemaining: null, priority };
      }
      const lethal = anyDamageKills(state, ctx.defs, seat, id, providers)
        ? 1
        : Math.max(1, might(id) - state.cards[id]!.damage);
      return { id, lethalRemaining: lethal + prevented, priority };
    }),
  };
  requestDecision(draft, seat, ASSIGN_COMBAT_DAMAGE, [option as unknown as DecisionOption], ctx, {
    ...resume,
    battlefield,
    role,
  });
}

/** Continue after `role`'s player assigned (467.2.c): the Defender next, then deal. */
function assigned(
  draft: Draft<GameState>,
  answer: Assignment,
  role: CombatDesignation,
  data: z.infer<typeof resumeSchema>,
  ctx: CombatContext,
  option: CombatDamageOption,
): void {
  const battlefield = data.battlefield as CardInstanceId;
  const combat = ongoingCombat(draft, battlefield);
  const seat = role === "attacker" ? combat.attacker : combat.defender;
  const assignments = option.targets.map((target) => {
    const amount = answer[target.id] ?? 0;
    const excess =
      target.lethalRemaining === null ? 0 : Math.max(0, amount - target.lethalRemaining);
    return { unit: target.id as CardInstanceId, amount, excess };
  });
  const excessDamage = assignments.reduce((total, assignment) => total + assignment.excess, 0);
  if (excessDamage > 0) {
    combat.excessDamage = {
      p1: 0,
      p2: 0,
      ...(combat.excessDamage ?? {}),
      [seat]: (combat.excessDamage?.[seat] ?? 0) + excessDamage,
    };
  }
  ctx.events.push({
    kind: "combatDamageAssigned",
    battlefield,
    seat,
    assignments,
    excessDamage,
  });
  if (role === "attacker") {
    askAssignment(draft, battlefield, "defender", ctx, { attackerAssignment: { ...answer } });
    return;
  }
  dealCombatDamage(draft, battlefield, data.attackerAssignment ?? {}, answer, ctx);
}

/**
 * 467.2.c.1.a, 467.2.d: every assigned damage is dealt at once, in one
 * `dealDamage`, as Combat damage. The damage to the Defenders has the
 * Attackers as its sources and the Attacker as responsible, and vice versa
 * (418.6.c.1, 418.6.b.4). Then 467.3.
 */
function dealCombatDamage(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  byAttacker: Assignment,
  byDefender: Assignment,
  ctx: CombatContext,
): void {
  const combat = ongoingCombat(draft, battlefield);
  const units = sides(draft as GameState, battlefield);
  const dealersOf = (role: CombatDesignation) =>
    combatDealers(draft as GameState, ctx, units[role]);
  const hitsOf = (
    assignment: Assignment,
    role: CombatDesignation,
    seat: Seat,
    dealers: readonly CardInstanceId[],
  ): DamageHit[] =>
    units[opposite(role)]
      .filter((unit) => (assignment[unit] ?? 0) > 0)
      .map((unit) => ({
        unit,
        amount: assignment[unit]!,
        from: { sources: dealers, responsible: seat },
      }));
  const hits = [
    ...hitsOf(byAttacker, "attacker", combat.attacker, dealersOf("attacker")),
    ...hitsOf(byDefender, "defender", combat.defender, dealersOf("defender")),
  ].filter((hit) => hit.from!.sources.length > 0);
  // Every hit carries its own origin; `source` and `responsible` here are unused.
  dealDamage(
    draft,
    hits,
    {
      source: null,
      responsible: combat.attacker,
      combat: true,
      rules: ctx.rules,
      defs: ctx.defs,
    },
    ctx.events,
  );
  proceedToResolution(draft, battlefield, ctx);
}

/**
 * 467.3: skip the FEPR, cancel the Outstanding Tasks and proceed to the
 * Resolution Step (`rules.combat.resolution`).
 */
function proceedToResolution(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: CombatContext,
): void {
  const combat = ongoingCombat(draft, battlefield);
  draft.pendingTasks = [];
  combat.step = "resolution";
  combatRules(ctx).resolution(draft, battlefield, ctx);
}

/** 467.2.c: one player's Combat Damage assignment; built into `DECISION_KINDS` (`rules.ts`). */
export const assignCombatDamage: DecisionKind<Assignment> = Object.freeze<DecisionKind<Assignment>>(
  {
    answerSchema,
    isLegal: (_state, decision, answer) => {
      const { total, targets } = optionOf(decision.options);
      return isLegalAssignment(total, targets, answer).ok;
    },
    resume: (draft, answer, ctx) => {
      const data = resumeSchema.parse(ctx.decision.resume);
      assigned(draft, answer, data.role, data, ctx, optionOf(ctx.decision.options));
    },
    soleAnswer: (_state, options) => {
      const { total, targets } = optionOf(options);
      return hasSingleLegalAssignment(total, targets)
        ? canonicalAssignment(total, targets)
        : undefined;
    },
    candidatesAreLegal: true,
    candidates: (_state, decision) => {
      const { total, targets } = optionOf(decision.options);
      return assignmentCandidates(total, targets);
    },
  },
);
