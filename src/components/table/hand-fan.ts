/**
 * Geometry of the hand fan (§5): one degree per card from the center and a
 * gentle arc whose ends drop up to 8px. Pure so the layout stays deterministic
 * and testable; the CSS applies the values on each slot.
 */

export interface FanSlot {
  /** Rotation in degrees, positive clockwise. */
  readonly angle: number;
  /** How far the slot sits below the center of the fan, in px. */
  readonly drop: number;
}

const round = (value: number) => Math.round(value * 10) / 10;

export function fanSlots(count: number): FanSlot[] {
  if (count <= 0) return [];
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, index) => {
    const offset = index - mid;
    return {
      angle: round(offset),
      drop: round(Math.min(8, Math.abs(offset) * 2.5)),
    };
  });
}
