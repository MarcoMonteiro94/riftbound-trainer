"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { SpotlightState } from "@/lib/sim/client/online/focus-cues";

/**
 * Estado Spotlight compartilhado pela mesa (header, placas, ação primária e
 * decisão). Fora da mesa o default é null: botão/placa continuam funcionando
 * sem beacon.
 */
const FocusSpotlightContext = createContext<SpotlightState | null>(null);

export function FocusSpotlightProvider({
  state,
  children,
}: {
  readonly state: SpotlightState | null;
  readonly children: ReactNode;
}) {
  return <FocusSpotlightContext.Provider value={state}>{children}</FocusSpotlightContext.Provider>;
}

export function useFocusSpotlight(): SpotlightState | null {
  return useContext(FocusSpotlightContext);
}

/**
 * Beacon curto na troca de estado: liga depois de um frame para a animação
 * CSS reiniciar também quando o elemento permanece montado (ex.: Resolve/Pass
 * no mesmo botão). Em `prefers-reduced-motion` o CSS remove a animação e mantém
 * a borda estática (`data-cued`).
 */
export function useBeacon(active: boolean, pulseKey: string | null): boolean {
  const [on, setOn] = useState(false);
  const previousKey = useRef<string | null>(null);
  useEffect(() => {
    if (!active || pulseKey === null) {
      previousKey.current = null;
      return;
    }
    if (previousKey.current === pulseKey) return;
    previousKey.current = pulseKey;
    const schedule = (run: () => void): (() => void) => {
      if (typeof requestAnimationFrame === "function") {
        const id = requestAnimationFrame(run);
        return () => cancelAnimationFrame(id);
      }
      const id = setTimeout(run, 0);
      return () => clearTimeout(id);
    };
    let cancelFirst: () => void = () => undefined;
    let cancelSecond: () => void = () => undefined;
    cancelFirst = schedule(() => {
      setOn(false);
      cancelSecond = schedule(() => setOn(true));
    });
    return () => {
      cancelFirst();
      cancelSecond();
    };
  }, [active, pulseKey]);
  return active && on;
}
