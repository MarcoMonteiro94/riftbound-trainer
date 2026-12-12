import { describe, expect, it } from "vitest";
import {
  assignmentCandidates,
  canonicalAssignment,
  isLegalAssignment,
  MAX_ASSIGNMENT_CANDIDATES,
  type AssignmentTarget,
} from "@/lib/sim/engine";

const t = (id: string, lethalRemaining: number | null, priority = 0): AssignmentTarget => ({
  id,
  lethalRemaining,
  priority,
});

describe("assignmentCandidates (467.2.c)", () => {
  it("is just the canonical assignment when the damage covers no choice", () => {
    expect(assignmentCandidates(3, [t("a", 3)])).toEqual([{ a: 3 }]);
    expect(assignmentCandidates(0, [t("a", 2), t("b", 2)])).toEqual([{}]);
  });

  it("starts with the canonical assignment and concentrates lethal in every other order", () => {
    const targets = [t("a", 2), t("b", 2)];
    expect(assignmentCandidates(3, targets)).toEqual([
      canonicalAssignment(3, targets),
      { b: 2, a: 1 },
    ]);
  });

  it("puts the leftover on the last unit of each order once every lethal is covered", () => {
    expect(assignmentCandidates(5, [t("a", 1), t("b", 1)])).toEqual([
      { a: 1, b: 4 },
      { b: 1, a: 4 },
    ]);
  });

  it("only reorders inside one priority (467.2.c.6–7)", () => {
    const targets = [t("tank1", 2, 0), t("tank2", 2, 0), t("back", 2, 1)];
    expect(assignmentCandidates(3, targets)).toEqual([
      { tank1: 2, tank2: 1 },
      { tank2: 2, tank1: 1 },
    ]);
    // Both Tanks get lethal in either order: one assignment only.
    expect(assignmentCandidates(5, targets)).toEqual([{ tank1: 2, tank2: 2, back: 1 }]);
  });

  it("returns distinct legal assignments, capped, the same on every call", () => {
    const targets = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => t(id, 2));
    const candidates = assignmentCandidates(7, targets);
    expect(candidates).toHaveLength(MAX_ASSIGNMENT_CANDIDATES);
    expect(new Set(candidates.map((c) => JSON.stringify(Object.entries(c).sort()))).size).toBe(
      candidates.length,
    );
    for (const candidate of candidates) {
      expect(isLegalAssignment(7, targets, candidate).ok).toBe(true);
    }
    expect(assignmentCandidates(7, targets)).toEqual(candidates);
  });

  it("varies which unit dies first, even with many targets of one priority", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const targets = ids.map((id) => t(id, 2));
    const firsts = assignmentCandidates(1, targets).map((c) => Object.keys(c));
    expect(firsts).toEqual(ids.slice(0, MAX_ASSIGNMENT_CANDIDATES).map((id) => [id]));
    const killed = assignmentCandidates(3, targets).map(
      (c) => Object.entries(c).find(([, amount]) => amount === 2)![0],
    );
    expect(new Set(killed).size).toBe(MAX_ASSIGNMENT_CANDIDATES);
  });

  it("leaves units that can't be dealt damage out of the lethal order", () => {
    const targets = [t("a", 2), t("immune", null), t("b", 2)];
    for (const candidate of assignmentCandidates(3, targets)) {
      expect(candidate.immune ?? 0).toBe(0);
      expect(isLegalAssignment(3, targets, candidate).ok).toBe(true);
    }
  });
});
