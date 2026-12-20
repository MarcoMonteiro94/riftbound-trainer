"use client";

import { useState } from "react";
import type { GoogleAuthStartResult, GoogleOAuthStatus } from "@/lib/auth/types";
import styles from "./landing.module.css";

export interface LandingGoogleButtonProps {
  readonly googleStatus?: GoogleOAuthStatus | undefined;
  readonly startGoogleAuthAction: (input: {
    readonly next?: string | undefined;
  }) => Promise<GoogleAuthStartResult>;
  /** Navegação injetável nos testes; padrão vai para a URL do provider. */
  readonly navigateTo?: ((url: string) => void) | undefined;
}

const STATUS_COPY: Record<Exclude<GoogleOAuthStatus, "enabled">, string> = {
  disabled: "Google sign-in isn't enabled yet. Use email and password instead.",
  unavailable: "Google sign-in is unavailable right now. Use email and password instead.",
};

function GoogleIcon() {
  return (
    <svg className={styles.googleIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3.01h3.87c2.26-2.09 3.57-5.16 3.57-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3.01c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.28v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.27A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.55.38-2.27V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l3.99-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l3.99 3.11C6.22 6.88 8.87 4.77 12 4.77Z"
      />
    </svg>
  );
}

/**
 * "Continue with Google" da landing pública (#1043): inicia o OAuth PKCE pela
 * mesma server action do /login e navega para a URL do provider. Sem provider
 * habilitado o botão fica desabilitado com uma explicação clara.
 */
export function LandingGoogleButton({
  googleStatus = "unavailable",
  startGoogleAuthAction,
  navigateTo,
}: LandingGoogleButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = googleStatus !== "enabled";
  const navigate = navigateTo ?? ((url: string) => window.location.assign(url));

  async function handleClick() {
    if (pending || disabled) return;
    setError(null);
    setPending(true);
    try {
      const result = await startGoogleAuthAction({ next: "/" });
      if (!result.ok) {
        setError(result.error);
        setPending(false);
        return;
      }
      setPending(false);
      navigate(result.url);
    } catch {
      setError("Google sign-in is unavailable right now. Use email and password instead.");
      setPending(false);
    }
  }

  return (
    <div className={styles.googleWrap}>
      <button
        type="button"
        className={`btn btn-secondary ${styles.googleButton}`}
        data-testid="public-landing-google-cta"
        disabled={pending || disabled}
        aria-busy={pending ? true : undefined}
        aria-describedby={disabled ? "public-landing-google-status" : undefined}
        onClick={() => void handleClick()}
      >
        <GoogleIcon />
        {pending ? "Redirecting to Google…" : "Continue with Google"}
      </button>
      {disabled && (
        <p
          id="public-landing-google-status"
          className={styles.googleStatus}
          role="status"
          data-testid="public-landing-google-status"
        >
          {STATUS_COPY[googleStatus]}
        </p>
      )}
      {error && (
        <p className={styles.googleStatus} role="alert" data-testid="public-landing-google-error">
          {error}
        </p>
      )}
    </div>
  );
}
