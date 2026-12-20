/**
 * Mensagens claras para o jogador a partir dos erros do Supabase Auth (#1003).
 * Texto em inglês; nunca ecoa detalhes internos nem tokens.
 */

export const ACCOUNTS_UNAVAILABLE_MESSAGE =
  "Accounts are unavailable right now. Try again later or continue as guest.";

export const AUTH_ERROR_MESSAGES = {
  invalidCredentials: "Incorrect email or password.",
  emailNotConfirmed: "Confirm your email address before signing in.",
  emailTaken: "An account with this email already exists. Sign in instead.",
  weakPassword: "Choose a stronger password (at least 8 characters).",
  invalidEmail: "Enter a valid email address.",
  rateLimited: "Too many attempts. Wait a moment and try again.",
  signupDisabled: "Creating new accounts is disabled right now.",
  network: ACCOUNTS_UNAVAILABLE_MESSAGE,
} as const;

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
