"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The /dev/table scenario menu: a native `<details>` that also closes on Escape and on a
 * click outside it, returning focus to its button (#510).
 */
export function ScenarioMenu({
  className,
  summary,
  children,
}: {
  readonly className?: string;
  readonly summary: ReactNode;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = ref.current;
    if (details === null) return;
    const focusButton = () => details.querySelector("summary")?.focus({ preventScroll: true });
    const close = () => {
      details.open = false;
      focusButton();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) {
        event.preventDefault();
        close();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!details.open || details.contains(event.target as Node)) return;
      details.open = false;
      // After the browser's own mousedown focus change, so the button keeps the focus.
      window.setTimeout(focusButton, 0);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, []);
  return (
    <details ref={ref} className={className} data-testid="preview-picker">
      {summary}
      {children}
    </details>
  );
}
