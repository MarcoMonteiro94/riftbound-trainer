"use client";

import type { ReactNode } from "react";
import { useBoardCanvas } from "@/components/table/use-board-canvas";

/** The preview's field, scaled like the game's board on a desktop (#642). */
export function CanvasField({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const observeField = useBoardCanvas();
  return (
    <div ref={observeField} className={className} data-area="field">
      {children}
    </div>
  );
}
