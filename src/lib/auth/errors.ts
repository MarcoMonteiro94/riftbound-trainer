/**
 * Mensagens claras para o jogador a partir dos erros do Supabase Auth (#1003).
 * Texto em inglês; nunca ecoa detalhes internos nem tokens.
 */

export const ACCOUNTS_UNAVAILABLE_MESSAGE = "Accounts are unavailable right now. Try again later.";

export const INVITE_ONLY_MESSAGE =
  "This site is invite-only. Ask the owner for an invite, then sign in with the invited Google account.";

export const AUTH_ERROR_MESSAGES = {
  invalidCredentials: "Incorrect email or password.",
  emailNotConfirmed: "Confirm your email address before signing in.",
  emailTaken: "An account with this email already exists. Sign in instead.",
  weakPassword: "Choose a stronger password (at least 8 characters).",
  invalidEmail: "Enter a valid email address.",
  rateLimited: "Too many attempts. Wait a moment and try again.",
  signupDisabled: INVITE_ONLY_MESSAGE,
  network: ACCOUNTS_UNAVAILABLE_MESSAGE,
} as const;

/** Mensagens do login com Google (#1024), em inglês e sem detalhes internos. */
export const GOOGLE_OAUTH_MESSAGES = {
  providerDisabled: "Google sign-in isn't enabled yet — use email and password.",
  unavailable: "Google sign-in is unavailable right now — use email and password.",
  missingCode: "Google sign-in didn't complete. Try again or use email and password.",
  cancelled: "Google sign-in was cancelled. You can try again or use email and password.",
  inviteOnly: INVITE_ONLY_MESSAGE,
  expired: "Google sign-in expired. Try again or use email and password.",
  failed: "Google sign-in couldn't be completed. Try again or use email and password.",
} as const;

/** Mensagens do Sign out quando a sessão não pode ser encerrada (#1123). */
export const SIGN_OUT_MESSAGES = {
  offline: "You're offline. Connect to the internet to sign out — you're still signed in.",
  failed: "Couldn't sign out. Check your connection and try again — you're still signed in.",
} as const;

export const OAUTH_CALLBACK_ERROR_CODES = [
  "missing_code",
  "cancelled",
  "invite_only",
  "provider_disabled",
  "expired",
  "failed",
  "accounts_unavailable",
] as const;

export type OAuthCallbackErrorCode = (typeof OAUTH_CALLBACK_ERROR_CODES)[number];

/** Só aceita os códigos conhecidos na query `authError` (nunca ecoa texto cru). */
export function oauthCallbackErrorCode(raw: unknown): OAuthCallbackErrorCode | null {
  if (typeof raw !== "string") return null;
  return (OAUTH_CALLBACK_ERROR_CODES as readonly string[]).includes(raw)
    ? (raw as OAuthCallbackErrorCode)
    : null;
}

export function oauthCallbackErrorMessage(code: OAuthCallbackErrorCode): string {
  switch (code) {
    case "missing_code":
      return GOOGLE_OAUTH_MESSAGES.missingCode;
    case "cancelled":
      return GOOGLE_OAUTH_MESSAGES.cancelled;
    case "invite_only":
      return GOOGLE_OAUTH_MESSAGES.inviteOnly;
    case "provider_disabled":
      return GOOGLE_OAUTH_MESSAGES.providerDisabled;
    case "expired":
      return GOOGLE_OAUTH_MESSAGES.expired;
    case "failed":
      return GOOGLE_OAUTH_MESSAGES.failed;
    case "accounts_unavailable":
      return ACCOUNTS_UNAVAILABLE_MESSAGE;
  }
}

export interface OAuthCallbackErrorInput {
  readonly code?: string | null | undefined;
  readonly error?: string | null | undefined;
  readonly errorCode?: string | null | undefined;
  readonly errorDescription?: string | null | undefined;
}

/**
 * Classifica o retorno do callback OAuth (query do GoTrue/provider ou erro do
 * `exchangeCodeForSession`) em um código interno. `null` quando há um `code`
 * para trocar e nenhum erro.
 */
export function classifyOAuthCallbackError(
  input: OAuthCallbackErrorInput,
): OAuthCallbackErrorCode | null {
  const code = input.code?.trim() ?? "";
  const error = input.error?.trim() ?? "";
  const errorCode = input.errorCode?.trim() ?? "";
  const description = input.errorDescription?.trim() ?? "";
  const hasError = error !== "" || errorCode !== "" || description !== "";
  if (hasError) {
    const combined = `${error} ${errorCode} ${description}`.toLowerCase();
    if (/signup_disabled|signups? not allowed|signup is disabled/.test(combined)) {
      return "invite_only";
    }
    if (/access_denied|cancel(l)?ed|user denied|denied/.test(combined)) return "cancelled";
    const providerIssue = /provider/.test(combined) || /unsupported/.test(combined);
    if (
      providerIssue &&
      /(not enabled|disabled|unsupported|provider_disabled|provider_not_enabled)/.test(combined)
    ) {
      return "provider_disabled";
    }
    if (
      /verifier|flow[ _-]?state|expired|invalid[ _-]?grant|invalid[ _-]?flow|auth[ _-]?code/.test(
        combined,
      )
    ) {
      return "expired";
    }
    return "failed";
  }
  if (code === "") return "missing_code";
  return null;
}

export interface AuthErrorLike {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
  readonly status?: number | undefined;
}

export function authErrorMessage(error: AuthErrorLike | null | undefined): string {
  if (!error) return AUTH_ERROR_MESSAGES.network;
  const code = (error.code ?? "").toLowerCase();
  const message = (error.message ?? "").toLowerCase();
  const combined = `${code} ${message}`;

  if (
    code === "invalid_credentials" ||
    combined.includes("invalid login credentials") ||
    combined.includes("invalid credentials")
  ) {
    return AUTH_ERROR_MESSAGES.invalidCredentials;
  }
  if (
    code === "email_not_confirmed" ||
    combined.includes("email not confirmed") ||
    combined.includes("email_not_confirmed")
  ) {
    return AUTH_ERROR_MESSAGES.emailNotConfirmed;
  }
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    combined.includes("already registered") ||
    combined.includes("already exists") ||
    combined.includes("user already")
  ) {
    return AUTH_ERROR_MESSAGES.emailTaken;
  }
  if (
    code === "weak_password" ||
    combined.includes("password should be") ||
    combined.includes("weak")
  ) {
    return AUTH_ERROR_MESSAGES.weakPassword;
  }
  if (code === "email_address_invalid" || combined.includes("invalid email")) {
    return AUTH_ERROR_MESSAGES.invalidEmail;
  }
  if (code.startsWith("over_") || combined.includes("rate limit") || error.status === 429) {
    return AUTH_ERROR_MESSAGES.rateLimited;
  }
  if (
    code === "signup_disabled" ||
    combined.includes("signups not allowed") ||
    combined.includes("signup is disabled")
  ) {
    return AUTH_ERROR_MESSAGES.signupDisabled;
  }
  return AUTH_ERROR_MESSAGES.network;
}
