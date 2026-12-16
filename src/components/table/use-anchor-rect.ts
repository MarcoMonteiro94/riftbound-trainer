"use client";

import { useLayoutEffect, useState, type CSSProperties } from "react";

export interface AnchorRect {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const same = (a: AnchorRect | null, b: AnchorRect | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height);

/**
 * The viewport box of the first element that matches `selector` (#474): a
 * prompt anchored to the table (a battlefield, the battlefield row) reads it
 * to sit next to it. It follows resizes of the window and of the element, and
 * measures again whenever `version` changes (the match state, which can move
 * the element without resizing it); null while `selector` is null or nothing
 * matches.
 */
export function useAnchorRect(selector: string | null, version?: unknown): AnchorRect | null {
  const [measured, setRect] = useState<AnchorRect | null>(null);
  // Layout effect: the box is known before paint, so an anchored prompt never flashes in the rail.
  useLayoutEffect(() => {
    if (selector === null || typeof document === "undefined") return;
    let element: Element | null = null;
    let observer: ResizeObserver | null = null;
    const measure = () => {
      const found = document.querySelector(selector);
      if (found !== element) {
        observer?.disconnect();
        element = found;
        if (element !== null && observer !== null) observer.observe(element);
      }
      if (element === null) {
        setRect((previous) => (previous === null ? previous : null));
        return;
      }
      const box = element.getBoundingClientRect();
      const next = {
        top: Math.round(box.top),
        left: Math.round(box.left),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
      setRect((previous) => (same(previous, next) ? previous : next));
    };
    if (typeof ResizeObserver !== "undefined") observer = new ResizeObserver(measure);
    measure();
    if (element !== null && observer !== null) observer.observe(element);
    window.addEventListener("resize", measure);
    // The table re-lays out on the frame after a state change; measure again then.
    const frame = window.requestAnimationFrame(measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [selector, version]);
  // A stale box from an earlier anchor never leaks out once the anchor is gone.
  return selector === null ? null : measured;
}

/** The box as CSS custom properties (`--{prefix}-top` and so on). */
export function anchorVars(prefix: string, rect: AnchorRect | null): CSSProperties | undefined {
  if (rect === null) return undefined;
  return {
    [`--${prefix}-top`]: `${rect.top}px`,
    [`--${prefix}-left`]: `${rect.left}px`,
    [`--${prefix}-width`]: `${rect.width}px`,
    [`--${prefix}-height`]: `${rect.height}px`,
  } as CSSProperties;
}
