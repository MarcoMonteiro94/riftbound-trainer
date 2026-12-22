"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { GOOGLE_OAUTH_MESSAGES } from "@/lib/auth/errors";
import { normalizeInviteEmail } from "@/lib/auth/invites";
import type { GoogleOAuthStatus, InviteAcceptResult } from "@/lib/auth/types";
import styles from "../../login/login.module.css";

export interface InviteScreenProps {
  readonly token: string;
  readonly googleStatus: GoogleOAuthStatus;
  readonly acceptInviteAction: (input: {
    readonly token: string;
    readonly email: string;
  }) => Promise<InviteAcceptResult>;
  /** Navegação para a URL do provider (injetável nos testes). */
  readonly navigateTo?: ((url: string) => void) | undefined;
}

const COPY = {
  title: "You're invited",
  lead: "Enter the Google email this invite is for.",
  submit: "Continue with Google",
  loading: "Redirecting to Google…",
} as const;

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

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      <svg viewBox="0 0 32 32" focusable="false">
        <path d="M16 2 29 16 16 30 3 16z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M16 8.5 23 16l-7 7.5L9 16z" fill="currentColor" />
        <path d="M16 12.5 19 16l-3 3.5L13 16z" fill="var(--color-bg)" />
      </svg>
    </span>
  );
}

export function InviteScreen({
  token,
  googleStatus,
  acceptInviteAction,
  navigateTo,
}: InviteScreenProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const googleDisabled = googleStatus !== "enabled";
  const navigate = navigateTo ?? ((url: string) => window.location.assign(url));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || googleDisabled) return;
    setError(null);
    const normalized = normalizeInviteEmail(email);
    if (normalized === null) {
      setFieldError(
        email.trim() === "" ? "Enter your Google email." : "Enter a valid email address.",
      );
      return;
    }
    setFieldError(null);
    setPending(true);
    try {
      const result = await acceptInviteAction({ token, email: normalized });
      if (!result.ok) {
        if ("redirect" in result) {
          setPending(false);
          window.location.replace(result.redirect);
          return;
        }
        if (result.fieldErrors?.email) setFieldError(result.fieldErrors.email);
        setError(result.error);
        setPending(false);
        return;
      }
      setPending(false);
      navigate(result.url);
    } catch {
      setError(GOOGLE_OAUTH_MESSAGES.unavailable);
      setPending(false);
    }
  }

  return (
    <main className={styles.page} data-testid="invite-screen">
      <section className={styles.card} aria-labelledby="invite-title">
        <div className={styles.brand} data-testid="invite-brand">
          <BrandMark />
          <span className={styles.brandWord}>
            <b>RIFTBOUND</b>
            <i>Trainer · Archive</i>
          </span>
        </div>

        <span className={styles.overline} data-testid="invite-overline">
          Invite
        </span>
        <h1 id="invite-title" className={styles.title}>
          {COPY.title}
        </h1>
        <p className={styles.lead}>{COPY.lead}</p>

        {error ? (
          <div className={styles.authError} role="alert" data-testid="invite-error">
            <AlertCircle aria-hidden="true" size={16} strokeWidth={2} />
            <p>{error}</p>
          </div>
        ) : null}

        <form className={styles.form} noValidate onSubmit={handleSubmit}>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor="invite-email" className={styles.label}>
                Google email
              </label>
            </div>
            <div
              className={
                fieldError ? `${styles.inputWrap} ${styles.inputWrapError}` : styles.inputWrap
              }
            >
              <input
                id="invite-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@gmail.com"
                className={styles.input}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldError) setFieldError(null);
                  if (error) setError(null);
                }}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? "invite-email-error" : undefined}
                aria-label="Google email"
                data-testid="invite-email"
                autoFocus
                disabled={pending}
              />
            </div>
            {fieldError ? (
              <p
                id="invite-email-error"
                className={styles.fieldError}
                data-testid="invite-email-error"
              >
                <AlertCircle aria-hidden="true" size={13} strokeWidth={2} />
                {fieldError}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            className={styles.primaryButton}
            data-testid="invite-google"
            disabled={pending || googleDisabled}
            aria-busy={pending ? true : undefined}
            aria-describedby={googleDisabled ? "invite-google-status" : undefined}
          >
            {pending ? (
              <>
                <Loader2 className={styles.spinner} aria-hidden="true" size={16} />
                {COPY.loading}
              </>
            ) : (
              <>
                <GoogleIcon />
                {COPY.submit}
              </>
            )}
          </button>
        </form>
        {googleDisabled ? (
          <p
            id="invite-google-status"
            className={styles.googleStatus}
            role="status"
            data-testid="invite-google-status"
          >
            {googleStatus === "disabled"
              ? GOOGLE_OAUTH_MESSAGES.providerDisabled
              : GOOGLE_OAUTH_MESSAGES.unavailable}
          </p>
        ) : null}
      </section>
    </main>
  );
}
