export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface LoginFieldErrors {
  readonly email?: string;
  readonly password?: string;
}

/** Field validation only: there is no auth backend yet, so nothing leaves the browser. */
export function validateLoginFields(email: string, password: string): LoginFieldErrors {
  const errors: { email?: string; password?: string } = {};
  const trimmedEmail = email.trim();
  if (!trimmedEmail) errors.email = "Enter your email address.";
  else if (!EMAIL_PATTERN.test(trimmedEmail)) errors.email = "Enter a valid email address.";
  if (!password) errors.password = "Enter your password.";
  else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return errors;
}

/** The primary action stays disabled while either field is empty. */
export function isLoginFormEmpty(email: string, password: string): boolean {
  return email.trim() === "" || password === "";
}

export const LOGIN_NOTICES = {
  signin: "Account sign-in isn't connected yet — continue as guest.",
  create: "Account creation isn't connected yet — continue as guest.",
  google: "Google sign-in isn't connected yet — continue as guest.",
  recovery: "Password recovery isn't connected yet — continue as guest.",
} as const;

export type LoginNoticeSource = keyof typeof LOGIN_NOTICES;
