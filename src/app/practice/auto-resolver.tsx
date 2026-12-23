"use client";

import { useEffect, useRef } from "react";
import { createAutoResolvePacer, type MatchController } from "@/lib/sim/client";
import { watchInterruptions } from "./watch-interruptions";

/**
 * Dá ritmo aos passes automáticos do Auto resolve (#1285): um passe por vez,
 * para o destaque da carta e o log aparecerem na ordem. Vale para o bot e para
 * a partida online (#1439); com "Skip animation" os passes saem sem pausa.
 */
export function AutoResolver({
  controller,
  skip = false,
}: {
  controller: MatchController;
  skip?: boolean;
}) {
  const skipRef = useRef(skip);
  const pacerRef = useRef<ReturnType<typeof createAutoResolvePacer> | null>(null);
  useEffect(() => {
    skipRef.current = skip;
    if (skip) pacerRef.current?.flush();
  }, [skip]);
  useEffect(() => {
    const pacer = createAutoResolvePacer({ skip: () => skipRef.current });
    pacerRef.current = pacer;
    // #1296: the countdown stops behind a modal or a hidden tab and starts over after.
    const unwatch = watchInterruptions((paused, responding) => {
      controller.setAutoResolveResponding(responding);
      controller.setAutoResolvePaused(paused);
    });
    controller.setAutoResolvePacer(pacer);
    return () => {
      unwatch();
      controller.setAutoResolvePacer(null);
      controller.setAutoResolvePaused(false);
      controller.setAutoResolveResponding(false);
      pacer.dispose();
      pacerRef.current = null;
    };
  }, [controller]);
  return null;
}
