"use client";

import { useCallback, useRef } from "react";
import { BOARD_CANVAS_MEDIA, boardCanvas } from "./board-canvas";

/**
 * Keeps `--board-scale`, `--board-w` and `--board-h` on the field (#642): the
 * desktop CSS lays the board out at that size and scales it to the field. On a
 * phone the variables are cleared and the board takes the field as it is.
 * Returns the ref callback for the field element.
 */
export function useBoardCanvas(): (element: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((element: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    if (!element || typeof window === "undefined") return;
    const media = window.matchMedia?.(BOARD_CANVAS_MEDIA);
    const clear = () => {
      element.style.removeProperty("--board-scale");
      element.style.removeProperty("--board-w");
      element.style.removeProperty("--board-h");
      delete element.dataset.canvas;
    };
    const update = () => {
      const canvas =
        media?.matches === true ? boardCanvas(element.clientWidth, element.clientHeight) : null;
      if (canvas === null) {
        clear();
        return;
      }
      element.style.setProperty("--board-scale", String(canvas.scale));
      element.style.setProperty("--board-w", `${canvas.width}px`);
      element.style.setProperty("--board-h", `${canvas.height}px`);
      element.dataset.canvas = "true";
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    media?.addEventListener?.("change", update);
    stop.current = () => {
      observer?.disconnect();
      media?.removeEventListener?.("change", update);
      clear();
    };
  }, []);
}
