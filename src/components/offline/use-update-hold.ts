"use client";

import { useEffect } from "react";
import { holdUpdate, type UpdateHold } from "@/lib/offline/update-hold";

/** Segura a atualização (#1459) enquanto o componente estiver nesta situação. */
export function useUpdateHold(hold: UpdateHold | null): void {
  useEffect(() => (hold === null ? undefined : holdUpdate(hold)), [hold]);
}
