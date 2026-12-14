/**
 * Reads of a draft without the cost of its proxies (#126).
 *
 * A pass that only reads (deriving effects, collecting keywords) is much
 * cheaper on a plain state, where a field access is a property read instead
 * of a proxy trap that also creates a child draft. An untouched draft is its
 * base state; a written one is snapshotted with `current`, which copies only
 * what was written. The snapshot is not live: use it for the pass, not after.
 */

import { current, isDraft, isModified, original, type Draft } from "immer";

export function readable<T extends object>(state: T): T {
  if (!isDraft(state)) return state;
  const draft = state as Draft<T>;
  return (isModified(draft) ? current(draft) : original(draft)) as T;
}
