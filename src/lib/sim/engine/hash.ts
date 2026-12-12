/**
 * Canonical serialization and state hashing, to compare replays.
 *
 * `canonicalJson` sorts object keys recursively, so key insertion order can
 * never change a hash. `fnv1a64` is FNV-1a 64-bit over the UTF-8 bytes,
 * computed on 16-bit limbs (no BigInt, no `crypto`): it is not cryptographic,
 * it only detects drift between two runs.
 */

import type { GameState } from "./types";

/**
 * JSON with recursively sorted object keys and no whitespace. `undefined`
 * object properties are dropped (as in JSON); in arrays they become `null`.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  }
  return `{${parts.join(",")}}`;
}

const encoder = new TextEncoder();
const hex16 = (limb: number) => limb.toString(16).padStart(4, "0");

/** FNV-1a 64-bit of the UTF-8 bytes of `text`, as 16 lowercase hex chars. */
export function fnv1a64(text: string): string {
  // Offset basis 0xcbf29ce484222325 in four 16-bit limbs, least significant first.
  let h0 = 0x2325;
  let h1 = 0x8422;
  let h2 = 0x9ce4;
  let h3 = 0xcbf2;
  for (const byte of encoder.encode(text)) {
    h0 ^= byte;
    // Multiply by the prime 0x100000001b3 = 2^40 + 0x1b3, modulo 2^64.
    const t0 = h0 * 0x1b3;
    const t1 = h1 * 0x1b3 + (t0 >>> 16);
    const t2 = h2 * 0x1b3 + (h0 << 8) + Math.floor(t1 / 0x10000);
    const t3 = h3 * 0x1b3 + (h1 << 8) + Math.floor(t2 / 0x10000);
    h0 = t0 & 0xffff;
    h1 = t1 & 0xffff;
    h2 = t2 & 0xffff;
    h3 = t3 & 0xffff;
  }
  return hex16(h3) + hex16(h2) + hex16(h1) + hex16(h0);
}

/** `fnv1a64` of `canonicalJson(value)`. */
export function hashValue(value: unknown): string {
  return fnv1a64(canonicalJson(value));
}

/** A stable hash of a game state: equal hashes mean two runs reached the same state. */
export function hashState(state: GameState): string {
  return hashValue(state);
}
