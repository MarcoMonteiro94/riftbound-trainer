"use client";

/**
 * Curved cyan arrow (§8) from the chain card (origin) to each chosen target,
 * visible while the item stays on the chain. Positions are read from the DOM on
 * every frame, because the cards also move without a view change or in the frames
 * after a resize (the scaled board, the Center band).
 */

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import { useView } from "@/lib/sim/client/react";
import styles from "./target-arrow.module.css";

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface ArrowPath {
  readonly key: string;
  readonly d: string;
  readonly source: string;
  readonly target: string;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function center(box: Box): Point {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * The arc from the source (the chain card or ability) to the target. It
 * leaves the side of the source that faces the target, falls toward the
 * target's row and arrives sideways, like a card being thrown across the
 * table (RiftAtlas). The control point stays above `floor` (the top of the
 * viewer's hand) and a quadratic curve never leaves the triangle of its three
 * points, so the arc never crosses the hand.
 */
export function curve(source: Box, target: Box, floor = Infinity): string {
  const goal = center(target);
  const start: Point =
    goal.x < source.left
      ? { x: source.left, y: source.top + source.height / 2 }
      : goal.x > source.right
        ? { x: source.right, y: source.top + source.height / 2 }
        : {
            x: source.left + source.width / 2,
            y: goal.y < source.top ? source.top : source.bottom,
          };
  const dx = goal.x - start.x;
  const dy = goal.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  let control: Point = { x: start.x + dx * 0.25, y: start.y + dy * 0.9 };
  // Too close to the straight line (a target on the source's row): bow it upward.
  const offset = ((control.x - start.x) * dy - (control.y - start.y) * dx) / length;
  const minimum = Math.min(90, length * 0.2);
  if (Math.abs(offset) < minimum) {
    const normal =
      dx >= 0 ? { x: dy / length, y: -dx / length } : { x: -dy / length, y: dx / length };
    control = {
      x: (start.x + goal.x) / 2 + normal.x * minimum,
      y: (start.y + goal.y) / 2 + normal.y * minimum,
    };
  }
  control = { x: control.x, y: Math.min(control.y, floor) };
  // Stop a little inside the target, on the side the arc comes from, so the head sits on the card.
  const back = Math.hypot(control.x - goal.x, control.y - goal.y) || 1;
  const inset = Math.min(target.width, target.height) * 0.22;
  const end: Point = {
    x: goal.x + ((control.x - goal.x) / back) * inset,
    y: goal.y + ((control.y - goal.y) / back) * inset,
  };
  const r = (n: number) => Math.round(n * 10) / 10;
  return `M ${r(start.x)} ${r(start.y)} Q ${r(control.x)} ${r(control.y)} ${r(end.x)} ${r(end.y)}`;
}

export function TargetArrow({ seat, show }: { readonly seat: Seat; readonly show: boolean }) {
  const view = useView(seat);
  const [paths, setPaths] = useState<readonly ArrowPath[]>([]);
  const item = [...view.chain.items].reverse().find((candidate) => {
    const targets = Object.values(candidate.frame?.targets ?? {}).flat();
    return targets.length > 0;
  });
  const itemId = item?.id ?? null;
  const targetIds = item
    ? Object.values(item.frame?.targets ?? {})
        .flat()
        .join(",")
    : "";

  useLayoutEffect(() => {
    if (!show || itemId === null || targetIds === "") return;
    let frame = 0;
    let last = "";
    const draw = (next: readonly ArrowPath[]) => {
      const key = next.map((path) => `${path.source} ${path.target} ${path.d}`).join("|");
      if (key === last) return;
      last = key;
      setPaths(next);
    };
    const measure = () => {
      frame = requestAnimationFrame(measure);
      // The chain shows its top item in more than one place (the desktop list, the phone's
      // floating card): start from whichever is on screen.
      const sourceEl = [
        ...document.querySelectorAll<HTMLElement>(`[data-chain-source="${itemId}"]`),
      ].find((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 1 && box.height > 1;
      });
      if (sourceEl === undefined) {
        draw([]);
        return;
      }
      const sourceBox = sourceEl.getBoundingClientRect();
      const hand = document
        .querySelector<HTMLElement>('[data-area="you"] [data-area="hand"]')
        ?.getBoundingClientRect();
      const floor = hand && hand.height > 0 ? hand.top - 8 : Infinity;
      const next: ArrowPath[] = [];
      for (const targetId of targetIds.split(",")) {
        const candidates = [
          ...document.querySelectorAll<HTMLElement>(`[data-card-id="${targetId}"]`),
        ];
        const targetEl = candidates.find((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 1 && box.height > 1;
        });
        if (targetEl === undefined) continue;
        const targetBox = targetEl.getBoundingClientRect();
        next.push({
          key: targetId,
          d: curve(sourceBox, targetBox, floor),
          source: itemId,
          target: targetId,
        });
      }
      draw(next);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [show, itemId, targetIds, view]);

  const visible =
    show && itemId !== null
      ? paths.filter((path) => path.source === itemId && targetIds.split(",").includes(path.target))
      : [];
  if (visible.length === 0 || typeof document === "undefined") return null;
  return createPortal(
    <svg
      className={styles.arrow}
      data-testid="target-arrow"
      data-source={visible[0]!.source}
      aria-hidden="true"
    >
      <defs>
        <marker
          id="target-arrow-head"
          markerUnits="userSpaceOnUse"
          markerWidth="14"
          markerHeight="14"
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-target)" />
        </marker>
      </defs>
      {visible.map((path) => (
        <g key={path.key} data-target-id={path.target}>
          <path className={styles.halo} d={path.d} />
          <path className={styles.line} d={path.d} markerEnd="url(#target-arrow-head)" />
        </g>
      ))}
    </svg>,
    document.querySelector('[data-testid="match-table"]') ?? document.body,
  );
}
