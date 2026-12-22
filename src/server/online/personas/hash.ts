/** Hash e sorteio determinísticos das personas (sem relógio nem `Math.random`). */

/** 32-bit FNV-1a over a short ASCII key; stable across processes and platforms. */
export function stableHash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic uniform [0, 1) draw derived from a key and salt. */
export function deterministicDraw(key: string, salt: string): number {
  return stableHash32(`${key}:${salt}`) / 0x1_0000_0000;
}
