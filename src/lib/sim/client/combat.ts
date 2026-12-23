/**
 * Modelo de leitura do Showdown/Combat e da atribuição de dano de combate
 * (#120). Puro: lê a projeção de um assento e o validador do engine
 * (`isLegalAssignment`, 467.2.c); não decide regra nenhuma. Todo texto que o
 * jogador vê sai em inglês com o vocabulário oficial.
 */

import {
  ASSIGN_COMBAT_DAMAGE,
  canonicalAssignment,
  isLegalAssignment,
  type Assignment,
  type AssignmentTarget,
  type AssignmentViolation,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type PendingDecision,
  type Seat,
} from "@/lib/sim/engine";
import { DEFAULT_SEAT_NAMES, type SeatNames } from "./seat-names";

type Who = string;

export interface ShowdownSummary {
  readonly battlefield: CardInstanceId;
  readonly battlefieldName: string;
  readonly kind: "Showdown" | "Combat";
  /** Combat only (466.2.c). */
  readonly attacker: Who | null;
  readonly defender: Who | null;
  /** Who holds Focus (345); null when nobody does. */
  readonly focus: Who | null;
  /** The other seat when it already passed Focus in this Showdown ("Bot passed", #749). */
  readonly passed: Who | null;
  /** One line: "Combat at X · Attacker: You · Defender: Opponent · Focus: You". */
  readonly text: string;
}

/** Neutral seat names for a spectator: "Player 1" / "Player 2". */
export function spectatorSeatName(seat: Seat, names?: SeatNames): string {
  return (names ?? DEFAULT_SEAT_NAMES)[seat];
}

/** The ongoing Showdown or Combat as `viewer` reads it; null in a Neutral State. */
export function showdownSummary(
  view: GameState,
  defs: CardDefinitionMap,
  viewer: Seat,
  opponentName: string = "Opponent",
  spectator = false,
  seatNames?: SeatNames,
): ShowdownSummary | null {
  const showdown = view.showdown;
  if (showdown === null) return null;
  const who = (seat: Seat | null): Who | null =>
    seat === null
      ? null
      : spectator
        ? spectatorSeatName(seat, seatNames)
        : seat === viewer
          ? "You"
          : opponentName;
  const battlefieldName =
    defs[view.cards[showdown.battlefield]?.defId ?? ""]?.name ?? "Battlefield";
  const kind = showdown.kind === "combat" ? "Combat" : "Showdown";
  const attacker = who(showdown.combat?.attacker ?? null);
  const defender = who(showdown.combat?.defender ?? null);
  const focus = who(showdown.focus);
  const parts = [`${kind} at ${battlefieldName}`];
  if (attacker !== null) parts.push(`Attacker: ${attacker}`);
  if (defender !== null) parts.push(`Defender: ${defender}`);
  parts.push(`Focus: ${focus ?? "None"}`);
  const passedSeat = focus === null ? null : (showdown.focusPasses.at(-1) ?? null);
  const passed =
    passedSeat === null
      ? null
      : spectator
        ? spectatorSeatName(passedSeat, seatNames)
        : showdown.focusPasses.some((seat) => seat !== viewer)
          ? opponentName
          : null;
  if (passed !== null) parts.push(`${passed} passed`);
  return {
    battlefield: showdown.battlefield,
    battlefieldName,
    kind,
    attacker,
    defender,
    focus,
    passed,
    text: parts.join(" · "),
  };
}

/** A pending Combat Damage assignment (467.2.c) the viewing seat can answer. */
export interface CombatAssignment {
  readonly decisionId: string;
  readonly seat: Seat;
  /** The summed Might to assign. */
  readonly total: number;
  /** The other side's units, in battlefield order. */
  readonly targets: readonly AssignmentTarget[];
}

const isTarget = (value: unknown): value is AssignmentTarget => {
  if (typeof value !== "object" || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === "string" &&
    typeof t.priority === "number" &&
    (t.lethalRemaining === null || typeof t.lethalRemaining === "number")
  );
};

/**
 * The pending decision as a Combat Damage assignment, or null when it is
 * another kind or its options are hidden (the projection of the seat that
 * does not decide).
 */
export function combatAssignmentOf(decision: PendingDecision | null): CombatAssignment | null {
  if (decision === null || decision.kind !== ASSIGN_COMBAT_DAMAGE) return null;
  const option = decision.options[0] as unknown;
  if (typeof option !== "object" || option === null) return null;
  const { total, targets } = option as { total?: unknown; targets?: unknown };
  if (typeof total !== "number" || !Array.isArray(targets) || !targets.every(isTarget)) {
    return null;
  }
  return { decisionId: decision.id, seat: decision.seat, total, targets };
}

const sumOf = (assignment: Assignment) =>
  Object.values(assignment).reduce((sum, amount) => sum + amount, 0);

const MESSAGES: Readonly<Record<Exclude<AssignmentViolation, "sum-mismatch">, string>> = {
  "unknown-target": "Assign damage only to the units in this Combat.",
  "invalid-amount": "Damage must be a whole number of 0 or more.",
  "lethal-first": "Assign lethal damage to one unit before damaging another.",
  "over-lethal": "Every unit needs lethal damage before any unit takes more.",
  "immune-before-lethal":
    "A unit that can't be dealt damage only takes damage left over after lethal.",
  priority: "Assign lethal damage to the units that come first before the others.",
};

/**
 * Why `assignment` is not legal, in one line for the player; null when it is.
 * The check is the engine's own validator (`isLegalAssignment`).
 */
export function assignmentProblem(
  total: number,
  targets: readonly AssignmentTarget[],
  assignment: Assignment,
): string | null {
  const check = isLegalAssignment(total, targets, assignment);
  if (check.ok) return null;
  if (check.reason === "sum-mismatch") {
    return `Assign all ${total} damage: ${sumOf(assignment)} assigned.`;
  }
  return MESSAGES[check.reason];
}

/**
 * The suggestion the "Auto-assign" button fills in (#764): lethal to each unit in
 * the order the rules give, leftover on the last unit that can take it. Always
 * legal (the engine's `canonicalAssignment`), so Confirm damage is one click away.
 */
export function suggestedAssignment(
  total: number,
  targets: readonly AssignmentTarget[],
): Record<string, number> {
  return canonicalAssignment(total, targets);
}
