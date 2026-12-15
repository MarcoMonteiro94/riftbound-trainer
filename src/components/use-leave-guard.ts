"use client";

/**
 * Avisa antes de sair de uma tela com trabalho não salvo (#273): o link de
 * saída chama o guarda, o back do browser cai numa entrada sentinela do
 * histórico e `beforeunload` cobre reload/fechar. A confirmação é inline e
 * mora em quem usa o hook; aqui não há UI.
 */

import { useEffect, useMemo, useRef } from "react";

const GUARD_KEY = "__riftboundLeaveGuard";

export interface LeaveGuardOptions {
  /** True while there is state worth protecting. */
  readonly active: boolean;
  /** Where to go when the browser Back is confirmed with no previous entry. */
  readonly fallbackHref: string;
  /** The user tried to leave with the browser Back; ask before leaving. */
  readonly onAttempt: () => void;
}

export interface LeaveGuard {
  /** Leave for `href` after the user confirmed. */
  leaveTo(href: string): void;
  /** Complete the browser Back the user confirmed. */
  leaveBack(): void;
  /** The caller is about to navigate on its own; keep the sentinel out of it. */
  release(): void;
}

export function useLeaveGuard({ active, fallbackHref, onAttempt }: LeaveGuardOptions): LeaveGuard {
  const attemptRef = useRef(onAttempt);
  const leavingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    attemptRef.current = onAttempt;
  }, [onAttempt]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const api = useMemo<LeaveGuard>(
    () => ({
      leaveTo(href) {
        leavingRef.current = true;
        // Replacing the sentinel keeps the history stack clean: Back from the
        // destination returns to the page the user came from, once.
        window.location.replace(href);
      },
      leaveBack() {
        leavingRef.current = true;
        if (window.history.length > 2) window.history.go(-2);
        else window.location.replace(fallbackHref);
      },
      release() {
        leavingRef.current = true;
      },
    }),
    [fallbackHref],
  );

  useEffect(() => {
    if (!active) {
      leavingRef.current = false;
      return;
    }
    const id = `guard-${Date.now()}-${Math.random()}`;
    window.history.pushState(
      { ...(window.history.state as Record<string, unknown> | null), [GUARD_KEY]: id },
      "",
    );
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leavingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onPopState = () => {
      if (leavingRef.current) return;
      // The browser went back to this page's own entry: restore the sentinel
      // and ask the screen to open its inline confirmation.
      window.history.pushState(
        { ...(window.history.state as Record<string, unknown> | null), [GUARD_KEY]: id },
        "",
      );
      attemptRef.current();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      // Guard turned off while staying (saved the draft, match ended): drop the
      // sentinel so Back does not need two presses later.
      if (!leavingRef.current && mountedRef.current) {
        queueMicrotask(() => {
          const state = window.history.state as Record<string, unknown> | null;
          if (state?.[GUARD_KEY] === id && !leavingRef.current && mountedRef.current) {
            window.history.back();
          }
        });
      }
    };
  }, [active]);

  return api;
}
