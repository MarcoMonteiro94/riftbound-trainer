"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Info,
  Layers,
  LibraryBig,
  Loader2,
  Lock,
  Mail,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { GOOGLE_OAUTH_MESSAGES } from "@/lib/auth/errors";
import type { AuthActionResult, GoogleAuthStartResult, GoogleOAuthStatus } from "@/lib/auth/types";
import { CardImage } from "@/components/cards";
import {
  isLoginFormEmpty,
  LOGIN_NOTICES,
  validateLoginFields,
  type LoginFieldErrors,
} from "./login-validation";
import styles from "./login.module.css";

export interface LoginArtCard {
  readonly name: string;
  readonly imageUrl: string | null;
}

export interface AuthCredentials {
  readonly email: string;
  readonly password: string;
  readonly next?: string | undefined;
}

export interface LoginScreenProps {
  readonly artCards: readonly LoginArtCard[];
  readonly cardCount: number;
  readonly starterDeckCount: number;
  /** Safe internal destination after a successful sign in. */
  readonly nextPath?: string | undefined;
  /** Provider Google no Supabase; desligado/indisponível mostra estado claro. */
  readonly googleStatus?: GoogleOAuthStatus | undefined;
  /** Erro devolvido pelo callback OAuth (`/login?authError=...`). */
  readonly initialError?: string | undefined;
  readonly signInAction: (input: AuthCredentials) => Promise<AuthActionResult>;
  readonly signUpAction: (input: AuthCredentials) => Promise<AuthActionResult>;
  readonly startGoogleAuthAction: (input: {
    readonly next?: string | undefined;
  }) => Promise<GoogleAuthStartResult>;
  /** Navegação para a URL do provider (injetável nos testes). */
  readonly navigateTo?: ((url: string) => void) | undefined;
}

type Mode = "signin" | "create";
type Pending = "form" | "google" | null;
type Notice =
  { readonly kind: "confirm"; readonly message: string } | { readonly kind: "recovery" };

const COPY: Record<
  Mode,
  {
    readonly title: string;
    readonly lead: string;
    readonly submit: string;
    readonly loading: string;
    readonly switchText: string;
    readonly switchAction: string;
  }
> = {
  signin: {
    title: "Sign in",
    lead: "Welcome back. Sign in to keep your decks and pick up your training.",
    submit: "Sign in to the archive",
    loading: "Signing in…",
    switchText: "New to Riftbound Trainer?",
    switchAction: "Create an account",
  },
  create: {
    title: "Create account",
    lead: "Create an account to keep your decks and progress on every device. You can still play as a guest.",
    submit: "Create account",
    loading: "Creating account…",
    switchText: "Already have an account?",
    switchAction: "Sign in",
  },
};

const ART_CARD_SIZES = "200px";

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

export function LoginScreen({
  artCards,
  cardCount,
  starterDeckCount,
  nextPath = "/",
  googleStatus = "enabled",
  initialError,
  signInAction,
  signUpAction,
  startGoogleAuthAction,
  navigateTo,
}: LoginScreenProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [pending, setPending] = useState<Pending>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [authError, setAuthError] = useState<string | null>(initialError ?? null);
  const signinTabRef = useRef<HTMLButtonElement>(null);
  const createTabRef = useRef<HTMLButtonElement>(null);

  const copy = COPY[mode];
  const busy = pending !== null;
  const empty = isLoginFormEmpty(email, password);
  const googleDisabled = googleStatus !== "enabled";
  const navigate = navigateTo ?? ((url: string) => window.location.assign(url));
  const cardClasses = [
    styles.artCard1,
    styles.artCard2,
    styles.artCard3,
    styles.artCard4,
    styles.artCard5,
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const nextErrors = validateLoginFields(email, password);
    setErrors(nextErrors);
    setAuthError(null);
    if (nextErrors.email || nextErrors.password) return;
    setNotice(null);
    setPending("form");
    try {
      const credentials: AuthCredentials = { email: email.trim(), password, next: nextPath };
      const result =
        mode === "signin" ? await signInAction(credentials) : await signUpAction(credentials);
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        setAuthError(result.error);
        setPending(null);
        return;
      }
      if (result.status === "confirm_email") {
        setPending(null);
        setNotice({ kind: "confirm", message: result.message });
        return;
      }
      setPending(null);
      router.replace(result.next);
      router.refresh();
    } catch {
      setAuthError(
        "Something went wrong while contacting accounts. Try again or continue as guest.",
      );
      setPending(null);
    }
  }

  async function handleGoogle() {
    if (busy || googleDisabled) return;
    setErrors({});
    setAuthError(null);
    setNotice(null);
    setPending("google");
    try {
      const result = await startGoogleAuthAction({ next: nextPath });
      if (!result.ok) {
        setAuthError(result.error);
        setPending(null);
        return;
      }
      setPending(null);
      navigate(result.url);
    } catch {
      setAuthError(GOOGLE_OAUTH_MESSAGES.unavailable);
      setPending(null);
    }
  }

  function handleForgot() {
    if (busy) return;
    setErrors({});
    setAuthError(null);
    setNotice({ kind: "recovery" });
  }

  function switchMode(next: Mode) {
    if (busy || next === mode) return;
    setMode(next);
    setErrors({});
    setNotice(null);
    setAuthError(null);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: Mode) {
    if (busy) return;
    let next: Mode;
    if (event.key === "ArrowRight") next = current === "signin" ? "create" : "signin";
    else if (event.key === "ArrowLeft") next = current === "signin" ? "create" : "signin";
    else if (event.key === "Home") next = "signin";
    else if (event.key === "End") next = "create";
    else return;
    event.preventDefault();
    if (next === current) return;
    switchMode(next);
    (next === "signin" ? signinTabRef : createTabRef).current?.focus();
  }

  return (
    <main className={styles.page} data-testid="login-screen">
      <aside className={styles.art} aria-label="About the archive">
        <Link href="/" className={styles.artBrand} aria-label="Riftbound Trainer home">
          <BrandMark />
          <span className={styles.brandWord} aria-hidden="true">
            <b>RIFTBOUND</b>
            <i>Trainer · Archive</i>
          </span>
        </Link>

        <div className={styles.cardsStage} aria-hidden="true" data-testid="login-art">
          {artCards.map((card, index) => (
            <div
              key={card.name}
              className={`${styles.artCard} ${cardClasses[index] ?? ""}`}
              data-testid="login-art-card"
            >
              <CardImage
                src={card.imageUrl}
                sizes={ART_CARD_SIZES}
                frameClassName={styles.cardArt}
              />
            </div>
          ))}
        </div>

        <div className={styles.artCopy}>
          <span className={styles.overline}>Your archive, wherever you play</span>
          <p className={styles.artTitle}>Pick up the board exactly where you left it.</p>
          <p className={styles.artText}>
            Deck lists, card rules and full matches stay ready on desktop and phone. Study the
            archive, then take the next play at your own pace.
          </p>
          <ul className={styles.facts} aria-label="Archive facts">
            <li>
              <Layers aria-hidden="true" size={13} strokeWidth={1.8} />
              <span className={styles.factNumber}>{cardCount}</span> cards indexed
            </li>
            <li>
              <LibraryBig aria-hidden="true" size={13} strokeWidth={1.8} />
              <span className={styles.factNumber}>{starterDeckCount}</span> starter decks
            </li>
            <li>
              <User aria-hidden="true" size={13} strokeWidth={1.8} />
              Local play, no account
            </li>
          </ul>
        </div>
      </aside>

      <section className={styles.formPanel} aria-labelledby="login-title">
        <div className={styles.top}>
          <Link href="/" className={styles.back} data-testid="login-back">
            <ArrowLeft aria-hidden="true" size={14} strokeWidth={1.8} />
            Back to home
          </Link>
        </div>

        <div className={styles.box}>
          <span className={styles.overline}>Access the archive</span>
          <h1 id="login-title" className={styles.title}>
            {copy.title}
          </h1>
          <p className={styles.lead}>{copy.lead}</p>

          {authError && (
            <div className={styles.authError} role="alert" data-testid="login-auth-error">
              <AlertCircle aria-hidden="true" size={16} strokeWidth={2} />
              <p>{authError}</p>
            </div>
          )}

          <div className={styles.seg} role="tablist" aria-label="Account mode">
            <button
              ref={signinTabRef}
              type="button"
              role="tab"
              id="login-tab-signin"
              aria-selected={mode === "signin"}
              aria-controls="login-panel"
              tabIndex={mode === "signin" ? 0 : -1}
              className={
                mode === "signin" ? `${styles.segButton} ${styles.segButtonOn}` : styles.segButton
              }
              data-testid="login-mode-signin"
              disabled={busy}
              onClick={() => switchMode("signin")}
              onKeyDown={(event) => handleTabKeyDown(event, "signin")}
            >
              Sign in
            </button>
            <button
              ref={createTabRef}
              type="button"
              role="tab"
              id="login-tab-create"
              aria-selected={mode === "create"}
              aria-controls="login-panel"
              tabIndex={mode === "create" ? 0 : -1}
              className={
                mode === "create" ? `${styles.segButton} ${styles.segButtonOn}` : styles.segButton
              }
              data-testid="login-mode-create"
              disabled={busy}
              onClick={() => switchMode("create")}
              onKeyDown={(event) => handleTabKeyDown(event, "create")}
            >
              Create account
            </button>
          </div>

          <form
            id="login-panel"
            role="tabpanel"
            aria-labelledby={mode === "signin" ? "login-tab-signin" : "login-tab-create"}
            className={styles.form}
            noValidate
            onSubmit={handleSubmit}
          >
            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="login-email" className={styles.label}>
                  Email
                </label>
              </div>
              <div
                className={
                  errors.email ? `${styles.inputWrap} ${styles.inputWrapError}` : styles.inputWrap
                }
              >
                <Mail className={styles.inputIcon} aria-hidden="true" size={16} strokeWidth={1.8} />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className={styles.input}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                    if (notice) setNotice(null);
                    if (authError) setAuthError(null);
                  }}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? "login-email-error" : undefined}
                  data-testid="login-email"
                  autoFocus
                  disabled={busy}
                />
              </div>
              {errors.email && (
                <p
                  id="login-email-error"
                  className={styles.fieldError}
                  data-testid="login-email-error"
                >
                  <AlertCircle aria-hidden="true" size={13} strokeWidth={2} />
                  {errors.email}
                </p>
              )}
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="login-password" className={styles.label}>
                  Password
                </label>
                <button
                  type="button"
                  className={styles.forgot}
                  data-testid="login-forgot"
                  disabled={busy}
                  onClick={handleForgot}
                >
                  Forgot password?
                </button>
              </div>
              <div
                className={
                  errors.password
                    ? `${styles.inputWrap} ${styles.inputWrapError}`
                    : styles.inputWrap
                }
              >
                <Lock className={styles.inputIcon} aria-hidden="true" size={16} strokeWidth={1.8} />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  placeholder="At least 8 characters"
                  className={styles.input}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errors.password)
                      setErrors((current) => ({ ...current, password: undefined }));
                    if (notice) setNotice(null);
                    if (authError) setAuthError(null);
                  }}
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? "login-password-error" : undefined}
                  data-testid="login-password"
                  disabled={busy}
                />
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  aria-controls="login-password"
                  data-testid="login-show-password"
                  disabled={busy}
                  onClick={() => setShowPassword((current) => !current)}
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" size={17} strokeWidth={1.8} />
                  ) : (
                    <Eye aria-hidden="true" size={17} strokeWidth={1.8} />
                  )}
                </button>
              </div>
              {errors.password && (
                <p
                  id="login-password-error"
                  className={styles.fieldError}
                  data-testid="login-password-error"
                >
                  <AlertCircle aria-hidden="true" size={13} strokeWidth={2} />
                  {errors.password}
                </p>
              )}
            </div>

            <div className={styles.optionsRow}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  className={styles.checkInput}
                  checked={keepSignedIn}
                  disabled={busy}
                  data-testid="login-keep-signed-in"
                  onChange={(event) => setKeepSignedIn(event.target.checked)}
                />
                <span className={styles.checkBox} aria-hidden="true">
                  {keepSignedIn && <Check size={12} strokeWidth={3.2} />}
                </span>
                Keep me signed in
              </label>
              <span className={styles.chip}>
                <Lock aria-hidden="true" size={12} strokeWidth={1.8} />
                Local first
              </span>
            </div>

            <button
              type="submit"
              className={styles.primaryButton}
              data-testid="login-submit"
              disabled={busy || empty}
              aria-busy={pending === "form" ? true : undefined}
            >
              {pending === "form" ? (
                <>
                  <Loader2 className={styles.spinner} aria-hidden="true" size={16} />
                  {copy.loading}
                </>
              ) : (
                <>
                  {copy.submit}
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={2} />
                </>
              )}
            </button>
          </form>

          {notice && (
            <div className={styles.notice} role="status" data-testid="login-notice">
              <Info className={styles.noticeIcon} aria-hidden="true" size={16} strokeWidth={1.8} />
              <div className={styles.noticeBody}>
                <p className={styles.noticeText}>
                  {notice.kind === "confirm" ? notice.message : LOGIN_NOTICES[notice.kind]}
                </p>
                <Link href="/play" className={styles.noticeCta} data-testid="login-notice-cta">
                  Continue as guest
                  <ArrowRight aria-hidden="true" size={14} strokeWidth={2} />
                </Link>
              </div>
            </div>
          )}

          <div className={styles.divider}>
            <span>or continue with</span>
          </div>

          <button
            type="button"
            className={styles.googleButton}
            data-testid="login-google"
            disabled={busy || googleDisabled}
            aria-busy={pending === "google" ? true : undefined}
            aria-describedby={googleDisabled ? "login-google-status" : undefined}
            onClick={() => void handleGoogle()}
          >
            {pending === "google" ? (
              <>
                <Loader2 className={styles.spinner} aria-hidden="true" size={16} />
                Redirecting to Google…
              </>
            ) : (
              <>
                <GoogleIcon />
                Continue with Google
              </>
            )}
          </button>
          {googleDisabled && (
            <p
              id="login-google-status"
              className={styles.googleStatus}
              role="status"
              data-testid="login-google-status"
            >
              {googleStatus === "disabled"
                ? GOOGLE_OAUTH_MESSAGES.providerDisabled
                : GOOGLE_OAUTH_MESSAGES.unavailable}
            </p>
          )}

          <p className={styles.switch}>
            {copy.switchText}{" "}
            <button
              type="button"
              className={styles.switchAction}
              data-testid="login-switch"
              disabled={busy}
              onClick={() => switchMode(mode === "signin" ? "create" : "signin")}
            >
              {copy.switchAction}
            </button>
          </p>

          <p className={styles.guest}>
            Just browsing?{" "}
            <Link href="/play" className={styles.guestLink} data-testid="login-guest">
              Continue as guest
              <ArrowRight aria-hidden="true" size={13} strokeWidth={2} />
            </Link>
          </p>

          <p className={styles.legal}>
            By continuing you agree to the fan-made terms of use.
            <br />
            Riftbound Trainer is not affiliated with Riot Games.
          </p>
        </div>
      </section>
    </main>
  );
}
