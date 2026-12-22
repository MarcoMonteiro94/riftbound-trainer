"use client";

import { LogOut } from "lucide-react";
import { useId, useState } from "react";
import { signOutAction } from "@/app/login/actions";
import { clearAllDrafts } from "@/app/decks/deck-draft";
import { clearOnlineAccountData } from "@/app/online/online-session";
import { SIGN_OUT_MESSAGES } from "@/lib/auth/errors";
import { clearAccountSnapshots } from "@/lib/offline/store";
import { sendAuthStateToServiceWorker } from "@/lib/offline/sw-auth";
import { clearActiveMatch, clearMatchResults } from "@/lib/sim/client/match-store";
import styles from "./SignOutButton.module.css";

export interface SignOutButtonProps {
  readonly className?: string | undefined;
  readonly testId?: string | undefined;
  readonly redirectTo?: string | undefined;
  /** Full-document navigation (injetável nos unitários). */
  readonly navigate?: ((url: string) => void) | undefined;
}

/**
 * Botão de logout (sidebar e tela de conta): encerra a sessão no servidor e só
 * navega depois de confirmado. Sem rede, o cookie httpOnly não pode ser apagado:
 * mostra o aviso e mantém a sessão, em vez de fingir logout na home cacheada (#1123).
 */
export function SignOutButton({
  className,
  testId = "sign-out",
  redirectTo,
  navigate,
}: SignOutButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  async function onClick() {
    if (pending) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setError(SIGN_OUT_MESSAGES.offline);
      return;
    }
    setPending(true);
    setError(null);
    let ok = false;
    try {
      const result = await signOutAction();
      ok = result?.ok === true;
    } catch {
      // The server action never reached the server (offline or network down).
    }
    if (!ok) {
      setPending(false);
      setError(SIGN_OUT_MESSAGES.failed);
      return;
    }
    clearMatchResults();
    clearActiveMatch();
    clearAllDrafts();
    clearOnlineAccountData();
    await clearAccountSnapshots().catch(() => {});
    // #1307: the worker drops protected shells, offline pack and API caches
    // before navigating, so a guest offline sees only the login/neutral notice.
    await sendAuthStateToServiceWorker(false).catch(() => {});
    setPending(false);
    // Full navigation after the server cleared the cookies and the worker
    // cleared its caches: discards the router cache and `/` is protected now
    // and lands on `/login` (#1307).
    const destination = redirectTo ?? "/";
    if (navigate) navigate(destination);
    else window.location.replace(destination);
  }

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={className}
        data-testid={testId}
        disabled={pending}
        aria-busy={pending ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onClick={() => void onClick()}
      >
        <LogOut aria-hidden="true" size={15} strokeWidth={1.8} />
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error ? (
        <p id={errorId} className={styles.error} role="alert" data-testid={`${testId}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
