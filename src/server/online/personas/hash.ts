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

/** Finalizador fmix32 (MurmurHash3): espalha cada bit da entrada por toda a saída. */
function fmix32(value: number): number {
  let hash = value;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/**
 * Como `deterministicDraw`, para sorteios em sequência (erro por jogada, troca
 * de deck): no FNV-1a puro o último caractere quase não se espalha, então
 * chaves vizinhas (seq 41, 42) davam quase o mesmo número e o erro vinha em
 * rajada. `deterministicDraw` fica como está: ritmo, desistência, Rematch e
 * seeds já calibrados dependem dele.
 */
export function scatteredDraw(key: string, salt: string): number {
  return fmix32(stableHash32(`${key}:${salt}`)) / 0x1_0000_0000;
}
