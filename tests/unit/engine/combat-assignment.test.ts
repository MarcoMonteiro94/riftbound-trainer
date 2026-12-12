import { describe, expect, it } from "vitest";
import {
  canonicalAssignment,
  hasSingleLegalAssignment,
  isLegalAssignment,
  nextInt,
  seedRng,
  sumCombatMight,
  type AssignmentTarget,
  type RngState,
} from "@/lib/sim/engine";

const unit = (id: string, lethalRemaining: number | null, priority = 0): AssignmentTarget => ({
  id,
  lethalRemaining,
  priority,
});

/** Four 3-Might units with no damage marked (examples of 467.2.c.3). */
const fourThrees = [unit("a", 3), unit("b", 3), unit("c", 3), unit("d", 3)];
/** Four 3-Might units with 1 damage marked each (example of 467.2.c.4). */
const fourWounded = [unit("a", 2), unit("b", 2), unit("c", 2), unit("d", 2)];

describe("sumCombatMight (467.2.a–b, 143.2.c)", () => {
  it.each([
    { mights: [3, -2, 1], sum: 4 },
    { mights: [], sum: 0 },
    { mights: [-1, -5], sum: 0 },
    { mights: [0, 2, 2], sum: 4 },
  ])("sums $mights to $sum with negatives as 0", ({ mights, sum }) => {
    expect(sumCombatMight(mights)).toBe(sum);
  });
});

describe("isLegalAssignment", () => {
  it.each([
    // 467.2.c.3 example
    {
      name: "c.3: 2/1/1/1 spread",
      total: 5,
      targets: fourThrees,
      a: { a: 2, b: 1, c: 1, d: 1 },
      ok: false,
      reason: "lethal-first",
    },
    { name: "c.3: 3 then 2", total: 5, targets: fourThrees, a: { a: 3, b: 2 }, ok: true },
    {
      name: "c.3: any unit may be first",
      total: 5,
      targets: fourThrees,
      a: { c: 2, d: 3 },
      ok: true,
    },
    // 467.2.c.4 example
    {
      name: "c.4: 3 on a wounded unit",
      total: 5,
      targets: fourWounded,
      a: { a: 3, b: 2 },
      ok: false,
      reason: "over-lethal",
    },
    {
      name: "c.4: 3 on a later wounded unit",
      total: 5,
      targets: fourWounded,
      a: { a: 2, b: 3 },
      ok: false,
      reason: "over-lethal",
    },
    { name: "c.4: 2/2/1", total: 5, targets: fourWounded, a: { a: 2, b: 2, c: 1 }, ok: true },
    // leftover after every unit has lethal
    {
      name: "leftover on the last unit",
      total: 10,
      targets: fourWounded,
      a: { a: 2, b: 2, c: 2, d: 4 },
      ok: true,
    },
    {
      name: "leftover on the first unit",
      total: 10,
      targets: fourWounded,
      a: { a: 4, b: 2, c: 2, d: 2 },
      ok: true,
    },
    {
      name: "leftover split",
      total: 11,
      targets: fourWounded,
      a: { a: 3, b: 3, c: 3, d: 2 },
      ok: true,
    },
    {
      name: "leftover but one unit short of lethal",
      total: 10,
      targets: fourWounded,
      a: { a: 5, b: 2, c: 2, d: 1 },
      ok: false,
      reason: "over-lethal",
    },
    {
      name: "single unit takes everything",
      total: 9,
      targets: [unit("a", 2)],
      a: { a: 9 },
      ok: true,
    },
    // sum and value checks
    {
      name: "sum below total",
      total: 5,
      targets: fourThrees,
      a: { a: 3, b: 1 },
      ok: false,
      reason: "sum-mismatch",
    },
    {
      name: "sum above total",
      total: 5,
      targets: fourThrees,
      a: { a: 3, b: 3 },
      ok: false,
      reason: "sum-mismatch",
    },
    {
      name: "negative value",
      total: 3,
      targets: fourThrees,
      a: { a: 4, b: -1 },
      ok: false,
      reason: "invalid-amount",
    },
    {
      name: "fractional value",
      total: 3,
      targets: fourThrees,
      a: { a: 2.5, b: 0.5 },
      ok: false,
      reason: "invalid-amount",
    },
    {
      name: "unknown target",
      total: 3,
      targets: fourThrees,
      a: { z: 3 },
      ok: false,
      reason: "unknown-target",
    },
    { name: "zero total, empty assignment", total: 0, targets: fourThrees, a: {}, ok: true },
    { name: "explicit zeros are fine", total: 3, targets: fourThrees, a: { a: 3, b: 0 }, ok: true },
    // 467.2.c.10: a unit that cannot be dealt damage
    {
      name: "c.10: immune unit gets 0, next unit owes lethal",
      total: 4,
      targets: [unit("k", null), unit("a", 3), unit("b", 3)],
      a: { a: 3, b: 1 },
      ok: true,
    },
    {
      name: "c.10: obligation moves to the others",
      total: 4,
      targets: [unit("k", null), unit("a", 3), unit("b", 3)],
      a: { a: 2, b: 2 },
      ok: false,
      reason: "lethal-first",
    },
    {
      name: "c.10: immune unit can't soak damage owed to others",
      total: 3,
      targets: [unit("k", null), unit("a", 3)],
      a: { k: 3 },
      ok: false,
      reason: "immune-before-lethal",
    },
    {
      name: "c.10: leftover may go to the immune unit",
      total: 5,
      targets: [unit("k", null), unit("a", 3)],
      a: { a: 3, k: 2 },
      ok: true,
    },
    {
      name: "c.10: only immune units",
      total: 4,
      targets: [unit("k", null), unit("j", null)],
      a: { k: 1, j: 3 },
      ok: true,
    },
    // priority (467.2.c.6–c.7, generic)
    {
      name: "priority: lower first",
      total: 4,
      targets: [unit("a", 3, 1), unit("t", 3, 0)],
      a: { t: 3, a: 1 },
      ok: true,
    },
    {
      name: "priority: skipping priority 0",
      total: 4,
      targets: [unit("a", 3, 1), unit("t", 3, 0)],
      a: { a: 3, t: 1 },
      ok: false,
      reason: "priority",
    },
    {
      name: "priority: priority 1 only",
      total: 3,
      targets: [unit("a", 3, 1), unit("t", 3, 0)],
      a: { a: 3 },
      ok: false,
      reason: "priority",
    },
    {
      name: "priority: free order inside a group",
      total: 5,
      targets: [unit("t1", 2, 0), unit("t2", 2, 0), unit("a", 3, 1)],
      a: { t2: 2, t1: 2, a: 1 },
      ok: true,
    },
    {
      name: "priority: partial inside the first group",
      total: 3,
      targets: [unit("t1", 2, 0), unit("t2", 2, 0), unit("a", 3, 1)],
      a: { t2: 2, t1: 1 },
      ok: true,
    },
  ])("$name", ({ total, targets, a, ok, reason }) => {
    const result = isLegalAssignment(total, targets, a as Record<string, number>);
    expect(result.ok).toBe(ok);
    if (!result.ok) expect(result.reason).toBe(reason);
  });

  it("accepts only the empty assignment when there are no targets", () => {
    expect(isLegalAssignment(5, [], {}).ok).toBe(true);
    expect(isLegalAssignment(5, [], { a: 5 }).ok).toBe(false);
  });

  it("rejects malformed inputs", () => {
    expect(() => isLegalAssignment(-1, fourThrees, {})).toThrow();
    expect(() => isLegalAssignment(1.5, fourThrees, {})).toThrow();
    expect(() => isLegalAssignment(3, [unit("a", 0)], {})).toThrow();
    expect(() => isLegalAssignment(3, [unit("a", 1), unit("a", 2)], {})).toThrow();
  });
});

describe("canonicalAssignment", () => {
  it.each([
    { name: "c.3 example", total: 5, targets: fourThrees, expected: { a: 3, b: 2 } },
    { name: "c.4 example", total: 5, targets: fourWounded, expected: { a: 2, b: 2, c: 1 } },
    {
      name: "leftover on the last damageable",
      total: 10,
      targets: fourWounded,
      expected: { a: 2, b: 2, c: 2, d: 4 },
    },
    {
      name: "priority before given order",
      total: 4,
      targets: [unit("a", 3, 1), unit("t", 3, 0)],
      expected: { t: 3, a: 1 },
    },
    {
      name: "skips immune units",
      total: 4,
      targets: [unit("k", null), unit("a", 3), unit("b", 3)],
      expected: { a: 3, b: 1 },
    },
    {
      name: "only immune units",
      total: 4,
      targets: [unit("k", null), unit("j", null)],
      expected: { k: 4 },
    },
    { name: "no targets", total: 4, targets: [], expected: {} },
    { name: "zero total", total: 0, targets: fourThrees, expected: {} },
  ])("$name", ({ total, targets, expected }) => {
    expect(canonicalAssignment(total, targets)).toEqual(expected);
  });
});

describe("hasSingleLegalAssignment", () => {
  it.each([
    { name: "one target", total: 7, targets: [unit("a", 3)], single: true },
    { name: "one immune target", total: 7, targets: [unit("k", null)], single: true },
    { name: "no targets", total: 7, targets: [], single: true },
    { name: "zero total", total: 0, targets: fourThrees, single: true },
    {
      name: "total ≤ lethal of a lone first-priority unit",
      total: 3,
      targets: [unit("t", 3, 0), unit("a", 2, 1), unit("b", 2, 1)],
      single: true,
    },
    {
      name: "total < lethal of a lone first-priority unit",
      total: 2,
      targets: [unit("t", 3, 0), unit("a", 2, 1), unit("b", 2, 1)],
      single: true,
    },
    {
      name: "spills into a group of two",
      total: 4,
      targets: [unit("t", 3, 0), unit("a", 2, 1), unit("b", 2, 1)],
      single: false,
    },
    {
      name: "fills groups exactly",
      total: 5,
      targets: [unit("t", 3, 0), unit("a", 2, 1), unit("b", 2, 2)],
      single: true,
    },
    { name: "exactly every lethal", total: 8, targets: fourWounded, single: true },
    { name: "leftover with two targets", total: 9, targets: fourWounded, single: false },
    { name: "same-priority group of four", total: 5, targets: fourThrees, single: false },
    {
      name: "immune unit with exact lethal elsewhere",
      total: 3,
      targets: [unit("k", null), unit("a", 3)],
      single: true,
    },
    {
      name: "immune unit with leftover",
      total: 4,
      targets: [unit("k", null), unit("a", 3)],
      single: false,
    },
  ])("$name → $single", ({ total, targets, single }) => {
    expect(hasSingleLegalAssignment(total, targets)).toBe(single);
  });
});

// --- Property tests: compare against a brute-force model of the rules -----

/**
 * Reference model straight from the rule text: pick an order that respects
 * priority (any order inside a group), give each damageable unit its full
 * lethal in turn (467.2.c.3) and never more (c.4); once every damageable unit
 * has lethal, the rest may go anywhere. Immune units (c.10) are skipped.
 */
function referenceLegalSet(total: number, targets: readonly AssignmentTarget[]): Set<string> {
  const ids = targets.map((t) => t.id);
  const key = (amounts: Record<string, number>) => ids.map((id) => amounts[id] ?? 0).join(",");
  const result = new Set<string>();
  const damageable = targets.filter((t) => t.lethalRemaining !== null);

  const orders: AssignmentTarget[][] = [];
  const permute = (rest: AssignmentTarget[], acc: AssignmentTarget[]) => {
    if (rest.length === 0) {
      orders.push(acc);
      return;
    }
    const minPriority = Math.min(...rest.map((t) => t.priority));
    for (const t of rest.filter((r) => r.priority === minPriority)) {
      permute(
        rest.filter((r) => r !== t),
        [...acc, t],
      );
    }
  };
  permute(damageable, []);

  for (const order of orders) {
    const amounts: Record<string, number> = {};
    let left = total;
    for (const t of order) {
      const give = Math.min(left, t.lethalRemaining as number);
      amounts[t.id] = give;
      left -= give;
    }
    if (left === 0) {
      result.add(key(amounts));
      continue;
    }
    if (targets.length === 0) continue;
    // Distribute the leftover over every target in all ways.
    const spread = (i: number, rem: number, acc: Record<string, number>) => {
      if (i === ids.length - 1) {
        result.add(key({ ...acc, [ids[i]!]: (acc[ids[i]!] ?? 0) + rem }));
        return;
      }
      for (let x = 0; x <= rem; x++) {
        spread(i + 1, rem - x, { ...acc, [ids[i]!]: (acc[ids[i]!] ?? 0) + x });
      }
    };
    spread(0, left, amounts);
  }
  if (targets.length === 0) result.add("");
  return result;
}

function allVectors(total: number, n: number): number[][] {
  if (n === 0) return [[]];
  if (n === 1) return [[total]];
  const out: number[][] = [];
  for (let x = 0; x <= total; x++) {
    for (const rest of allVectors(total - x, n - 1)) out.push([x, ...rest]);
  }
  return out;
}

function randomCase(rng: RngState): { total: number; targets: AssignmentTarget[]; rng: RngState } {
  let r = rng;
  const draw = (bound: number) => {
    const d = nextInt(r, bound);
    r = d.rng;
    return d.value;
  };
  const count = draw(5); // 0–4 targets
  const targets: AssignmentTarget[] = [];
  for (let i = 0; i < count; i++) {
    const immune = draw(6) === 0;
    targets.push(unit(`u${i}`, immune ? null : 1 + draw(4), draw(3)));
  }
  return { total: draw(10), targets, rng: r };
}

describe("properties (seeded)", () => {
  it("isLegalAssignment and hasSingleLegalAssignment match the brute-force model; canonical is legal", () => {
    let rng = seedRng(28);
    for (let i = 0; i < 400; i++) {
      const c = randomCase(rng);
      rng = c.rng;
      const { total, targets } = c;
      const legal = referenceLegalSet(total, targets);

      const canonical = canonicalAssignment(total, targets);
      expect(isLegalAssignment(total, targets, canonical)).toEqual({ ok: true });
      expect(hasSingleLegalAssignment(total, targets)).toBe(legal.size === 1);

      if (targets.length === 0) continue;
      for (const vector of allVectors(total, targets.length)) {
        const assignment = Object.fromEntries(targets.map((t, j) => [t.id, vector[j]!]));
        const expected = legal.has(vector.join(","));
        expect(
          isLegalAssignment(total, targets, assignment).ok,
          JSON.stringify({ total, targets, assignment }),
        ).toBe(expected);
      }
    }
  });
});
