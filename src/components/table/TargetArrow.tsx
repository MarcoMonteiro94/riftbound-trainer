"use client";

/**
 * Curved cyan arrow (§8) from the chain card (origin) to each chosen target,
 * visible while the item stays on the chain. Positions are read from the DOM
 * after layout, so it follows the board at every viewport.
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

function center(box: Box) {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function curve(source: Box, target: Box): string {
  const start = { x: source.right, y: source.top + source.height / 2 };
  const end = center(target);
  if (end.x < start.x) start.x = source.left;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend = Math.min(80, length * 0.22);
  let cx = (start.x + end.x) / 2 + (-dy / length) * bend;
  let cy = (start.y + end.y) / 2 + (dx / length) * bend;
  // Keep the bow above the straight line so it reads as a thrown arc.
  if (cy > Math.max(start.y, end.y)) {
    cx = (start.x + end.x) / 2 + (dy / length) * bend;
    cy = (start.y + end.y) / 2 + (-dx / length) * bend;
  }
  return `M ${start.x} ${start.y} Q ${cx} ${cy} ${end.x} ${end.y}`;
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
    const measure = () => {
      const sourceEl = document.querySelector<HTMLElement>(`[data-chain-source="${itemId}"]`);
      if (sourceEl === null) {
        setPaths([]);
        return;
      }
      const sourceBox = sourceEl.getBoundingClientRect();
      if (sourceBox.width <= 1 || sourceBox.height <= 1) {
        setPaths([]);
        return;
      }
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
          d: curve(sourceBox, targetBox),
          source: itemId,
          target: targetId,
        });
      }
      setPaths(next);
    };
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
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
          markerWidth="10"
          markerHeight="10"
          refX="8"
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
    document.body,
  );
}
