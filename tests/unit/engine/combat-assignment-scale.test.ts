import { describe, expect, it } from "vitest";
import {
  assignmentCandidates,
  canonicalAssignment,
  isLegalAssignment,
  type AssignmentTarget,
} from "@/lib/sim/engine";

/** #599: dezenas de alvos: a validação é O(n) e as candidatas são uma amostra limitada. */
const targets = (n: number): AssignmentTarget[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    lethalRemaining: 1 + (i % 4),
    priority: i % 3,
  }));

describe("atribuição de dano com muitos alvos (#599)", () => {
  it.each([12, 48, 200])("com %i alvos: forma canônica legal e candidatas rápidas", (n) => {
    const list = targets(n);
    const total = 3 * n;
    const start = performance.now();
    const canonical = canonicalAssignment(total, list);
    expect(isLegalAssignment(total, list, canonical).ok).toBe(true);
    const candidates = assignmentCandidates(total, list);
    for (const candidate of candidates) {
      expect(isLegalAssignment(total, list, candidate).ok).toBe(true);
    }
    expect(candidates.length).toBeLessThanOrEqual(8);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it("rejeita uma resposta ilegal em tempo linear (soma errada, alvo desconhecido)", () => {
    const list = targets(200);
    const start = performance.now();
    expect(isLegalAssignment(10, list, { c0: 1 })).toEqual({ ok: false, reason: "sum-mismatch" });
    expect(isLegalAssignment(1, list, { nobody: 1 })).toEqual({
      ok: false,
      reason: "unknown-target",
    });
    expect(performance.now() - start).toBeLessThan(50);
  });
});
