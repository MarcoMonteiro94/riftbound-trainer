"use server";

import { revalidatePath } from "next/cache";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { ACCOUNTS_UNAVAILABLE_MESSAGE, authErrorMessage } from "@/lib/auth/errors";
import { safeNextPath } from "@/lib/auth/redirect";
import { clearSupabaseAuthCookies, createServerSupabase } from "@/lib/auth/server";
import type { AuthActionResult, AuthFieldErrors, SignOutResult } from "@/lib/auth/types";
import { MIN_PASSWORD_LENGTH, validateLoginFields } from "./login-validation";

interface AuthInput {
  readonly email: string;
  readonly password: string;
  readonly next?: string | undefined;
}

function parseAuthInput(
  input: unknown,
): { ok: true; value: AuthInput } | { ok: false; error: string; fieldErrors: AuthFieldErrors } {
  if (typeof input !== "object" || input === null) {
    return { ok: false, error: "Invalid account request.", fieldErrors: {} };
  }
  const record = input as Record<string, unknown>;
  const email = typeof record.email === "string" ? record.email.trim() : "";
  const password = typeof record.password === "string" ? record.password : "";
  const next = typeof record.next === "string" ? record.next : undefined;
  const fieldErrors = validateLoginFields(email, password);
  if (fieldErrors.email || fieldErrors.password) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors };
  }
  if (email.length > 254 || password.length > 256) {
    return { ok: false, error: "Invalid account request.", fieldErrors: {} };
  }
  return { ok: true, value: { email, password, next } };
}

export async function signInAction(input: unknown): Promise<AuthActionResult> {
  const parsed = parseAuthInput(input);
  if (!parsed.ok) return parsed;
  if (readSupabasePublicConfig() === null) {
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }
  try {
    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.signInWithPassword({
      email: parsed.value.email,
      password: parsed.value.password,
    });
    if (error) return { ok: false, error: authErrorMessage(error) };
    revalidatePath("/", "layout");
    return { ok: true, status: "signed_in", next: safeNextPath(parsed.value.next) };
  } catch {
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }
}

export async function signUpAction(input: unknown): Promise<AuthActionResult> {
  const parsed = parseAuthInput(input);
  if (!parsed.ok) return parsed;
  if (parsed.value.password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: {
        password: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      },
    };
  }
  if (readSupabasePublicConfig() === null) {
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.value.email,
      password: parsed.value.password,
    });
    if (error) return { ok: false, error: authErrorMessage(error) };
    if (!data.session) {
      return {
        ok: true,
        status: "confirm_email",
        message:
          "Check your email to confirm your account, then sign in. You can keep playing as a guest meanwhile.",
      };
    }
    revalidatePath("/", "layout");
    return { ok: true, status: "signed_in", next: safeNextPath(parsed.value.next) };
  } catch {
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }
}

export async function signOutAction(): Promise<SignOutResult> {
  try {
    if (readSupabasePublicConfig() !== null) {
      const supabase = await createServerSupabase();
      try {
        await supabase.auth.signOut();
      } catch {
        // Network failure still clears the local session cookies below.
      }
    }
  } finally {
    await clearSupabaseAuthCookies();
    revalidatePath("/", "layout");
  }
  return { ok: true };
}
