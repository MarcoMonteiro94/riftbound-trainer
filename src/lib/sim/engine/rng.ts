/**
 * Deterministic PRNG as pure functions over an `RngState`.
 *
 * Randomness lives in `GameState.rng` so a match replays exactly from its seed
 * and intent log. Every function returns the advanced state instead of
 * mutating, so a rejected intent leaves the stream untouched.
 *
 * mulberry32 is tiny and fast but brute-forceable from a few draws, so it is
 * only fit for local play; the online generator (sha256-ctr) comes in Phase 7
 * behind the same interface.
 */

const UINT32_RANGE = 0x1_0000_0000;

/** mulberry32 state: a uint32. */
export interface Mulberry32State {
  readonly state: number;
}

export type RngState = Mulberry32State;

/** Seed a generator from any integer (taken modulo 2^32). */
export function seedRng(seed: number): RngState {
  return { state: seed >>> 0 };
}

function mulberry32(state: number): { value: number; state: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: (t ^ (t >>> 14)) >>> 0, state: next };
}

/** Advance the generator once and return a uniform uint32. */
export function nextUint32(rng: RngState): { value: number; rng: RngState } {
  const draw = mulberry32(rng.state);
  return { value: draw.value, rng: { state: draw.state } };
}

/**
 * Uniform integer in `[0, boundExclusive)`. Rejection sampling, because a plain
 * modulo would bias low values whenever the bound does not divide 2^32.
 */
export function nextInt(rng: RngState, boundExclusive: number): { value: number; rng: RngState } {
  if (!Number.isInteger(boundExclusive) || boundExclusive < 1 || boundExclusive > UINT32_RANGE) {
    throw new RangeError(`nextInt bound must be an integer in [1, 2^32], got ${boundExclusive}`);
  }
  const limit = UINT32_RANGE - (UINT32_RANGE % boundExclusive);
  let current = rng;
  for (;;) {
    const draw = nextUint32(current);
    current = draw.rng;
    if (draw.value < limit) return { value: draw.value % boundExclusive, rng: current };
  }
}

/** Fisher–Yates shuffle returning a new array; the input is not touched. */
export function shuffle<T>(rng: RngState, items: readonly T[]): { items: T[]; rng: RngState } {
  const result = [...items];
  let current = rng;
  for (let i = result.length - 1; i > 0; i--) {
    const draw = nextInt(current, i + 1);
    current = draw.rng;
    const j = draw.value;
    const tmp = result[i] as T;
    result[i] = result[j] as T;
    result[j] = tmp;
  }
  return { items: result, rng: current };
}
