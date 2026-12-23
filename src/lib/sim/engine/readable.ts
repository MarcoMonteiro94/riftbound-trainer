/**
 * Reads of a draft without the cost of its proxies (#126).
 *
 * A pass that only reads (deriving effects, collecting keywords) is much
 * cheaper on a plain state, where a field access is a property read instead
 * of a proxy trap that also creates a child draft. An untouched draft is its
 * base state; a written one is snapshotted into a plain tree, copying only
 * the objects the draft actually changed. The snapshot is not live: use it
 * for the pass, not after.
 *
 * #471: Immer's own `current` walks the draft through its proxy traps and
 * rebuilds every touched object with descriptor copies; on the bot loop
 * (thousands of reads per match) that dominated the profile. The snapshot
 * below reads the draft's internal state directly to copy only modified
 * nodes; it returns the same values as `current`, and falls back to it for
 * the collection types this engine does not use.
 *
 * #1359: Immer's production builds rename the fields of that internal state
 * (`modified_`, `copy_`, `base_`, `type_`); only the draft symbol is stable.
 * The fast path runs only when the internal state has the shape read here
 * (`typeof modified_ === "boolean"`); otherwise, and for child drafts inside
 * `snapshot`, it falls back to the public `current`. Never name the renamed
 * fields here: they change between Immer versions.
 */

import { current, isDraft, original, type Draft } from "immer";

const DRAFT_STATE = Symbol.for("immer-state");

interface ImmerState {
  readonly type_: number;
  readonly modified_: boolean;
  readonly base_: unknown;
  readonly copy_: unknown;
}

function draftState(value: object): ImmerState | undefined {
  return (value as Record<symbol, ImmerState | undefined>)[DRAFT_STATE];
}

function snapshot(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const state = draftState(value);
  if (state === undefined) {
    // A plain object assigned to the draft can hold child drafts (a spread of a
    // draft card): resolve those direct children and keep the rest by reference.
    if (Array.isArray(value)) {
      let out: unknown[] | undefined;
      for (let i = 0; i < value.length; i++) {
        const item = value[i];
        if (!isDraft(item)) continue;
        out ??= [...value];
        out[i] = snapshot(item);
      }
      return out ?? value;
    }
    const record = value as Record<string, unknown>;
    let out: Record<string, unknown> | undefined;
    for (const key of Object.keys(record)) {
      const item = record[key];
      if (!isDraft(item)) continue;
      out ??= { ...record };
      out[key] = snapshot(item);
    }
    return out ?? value;
  }
  if (typeof state.modified_ !== "boolean") return current(value as object);
  if (!state.modified_) return state.base_;
  if (state.type_ !== 0 && state.type_ !== 1) return current(value as object);
  const copy = state.copy_;
  if (copy === null || copy === undefined) return state.base_;
  const base = state.base_ as Record<string, unknown> | unknown[] | null;
  if (state.type_ === 1) {
    const source = copy as unknown[];
    const out = new Array(source.length);
    const baseArray = base as unknown[] | null;
    for (let i = 0; i < source.length; i++) {
      const item = source[i];
      out[i] = baseArray !== null && item === baseArray[i] ? item : snapshot(item);
    }
    return out;
  }
  const source = copy as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const baseObject = base as Record<string, unknown> | null;
  for (const key of Object.keys(source)) {
    const item = source[key];
    out[key] = baseObject !== null && item === baseObject[key] ? item : snapshot(item);
  }
  return out;
}

export function readable<T extends object>(state: T): T {
  if (!isDraft(state)) return state;
  const internal = draftState(state as object);
  if (internal === undefined || typeof internal.modified_ !== "boolean") {
    return current(state as Draft<T>) as T;
  }
  if (!internal.modified_) return original(state as Draft<T>) as T;
  return snapshot(state) as T;
}

/**
 * Marca um estado que o engine promete não mudar mais (o caminho `trusted` não
 * congela em profundidade, então `Object.isFrozen` não basta): uma propriedade
 * simbólica não enumerável no próprio estado, fora do JSON/hash e sem estado
 * de módulo (#1313). Um estado comum/mutável continua fora.
 */
const READ_ONLY = Symbol("rb.readOnly");

export function markReadOnly<T extends object>(state: T): T {
  if (!Object.isFrozen(state) && Object.isExtensible(state) && !(READ_ONLY in state)) {
    Object.defineProperty(state, READ_ONLY, { value: true });
  }
  return state;
}

/** Se o estado não muda mais: congelado ou marcado pelo caminho `trusted`. */
export function isReadOnly(state: object): boolean {
  return Object.isFrozen(state) || (state as Record<symbol, unknown>)[READ_ONLY] === true;
}
