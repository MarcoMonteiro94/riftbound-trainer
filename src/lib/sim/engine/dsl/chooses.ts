/**
 * Whether the effect running in `frame` chose or targeted `id` ("a spell or
 * ability that chooses me"). Kept apart from the interpreter so step modules
 * can read it without an import cycle.
 */

import type { CardInstanceId } from "../types";
import type { BoundValue } from "./evaluate";
import type { ExecutorFrame } from "./interpreter";
import { TRIGGER_SUBJECT_BINDING } from "./trigger";

/**
 * Whether `frame`'s targets or bindings chosen by its steps include `id`.
 * The implicit `it` binding of a Triggered Ability is the event's subject,
 * not something the ability chose.
 */
export function frameChooses(frame: ExecutorFrame, id: CardInstanceId): boolean {
  const has = (value: BoundValue | undefined) => Array.isArray(value) && value.includes(id);
  return (
    Object.values(frame.targets).some((group) => group.includes(id)) ||
    Object.entries(frame.bindings).some(
      ([name, value]) => name !== TRIGGER_SUBJECT_BINDING && has(value),
    )
  );
}
