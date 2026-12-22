import { describe, expect, it } from "vitest";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import {
  ACCOUNTS_UNAVAILABLE_MESSAGE,
  authErrorMessage,
  INVITE_ONLY_MESSAGE,
} from "@/lib/auth/errors";
import { safeNextPath } from "@/lib/auth/redirect";

describe("safeNextPath", () => {
  it("accepts internal paths with query and fragment", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/decks")).toBe("/decks");
    expect(safeNextPath("/decks/abc?add=Incinerate#top")).toBe("/decks/abc?add=Incinerate#top");
    expect(safeNextPath("  /online  ")).toBe("/online");
  });

  it.each([
    undefined,
    null,
    42,
    "",
    "   ",
    "decks",
    "https://evil.example/decks",
    "//evil.example/decks",
    "/\\evil.example",
    "javascript:alert(1)",
    "/decks\r\nSet-Cookie: x=1",
    "/" + "a".repeat(600),
  ])("rejects %s and falls back", (raw) => {
    expect(safeNextPath(raw, "/play")).toBe("/play");
  });

  it("uses / as the default fallback", () => {
    expect(safeNextPath("https://evil.example")).toBe("/");
  });
});

describe("authErrorMessage", () => {
  it("maps invalid credentials and unconfirmed email", () => {
    expect(authErrorMessage({ code: "invalid_credentials" })).toBe("Incorrect email or password.");
    expect(authErrorMessage({ message: "Invalid login credentials" })).toBe(
      "Incorrect email or password.",
    );
    expect(authErrorMessage({ code: "email_not_confirmed" })).toBe(
      "Confirm your email address before signing in.",
    );
  });

  it("maps existing account, weak password, invalid email, rate limits and disabled signup", () => {
    expect(authErrorMessage({ code: "user_already_exists" })).toContain("already exists");
    expect(authErrorMessage({ message: "User already registered" })).toContain("already exists");
    expect(authErrorMessage({ code: "weak_password" })).toContain("stronger password");
    expect(authErrorMessage({ code: "email_address_invalid" })).toContain("valid email");
    expect(authErrorMessage({ status: 429 })).toContain("Too many attempts");
    expect(authErrorMessage({ code: "over_email_send_rate_limit" })).toContain("Too many attempts");
    expect(authErrorMessage({ code: "signup_disabled" })).toBe(INVITE_ONLY_MESSAGE);
  });

  it("falls back to a clear unavailable message and never echoes unknown internals", () => {
    expect(authErrorMessage({ message: "boom inside postgres" })).toBe(
      ACCOUNTS_UNAVAILABLE_MESSAGE,
    );
    expect(authErrorMessage(null)).toBe(ACCOUNTS_UNAVAILABLE_MESSAGE);
  });
});

describe("Supabase public config", () => {
  it("reads URL and public key, preferring the documented NEXT_PUBLIC names", () => {
    expect(
      readSupabasePublicConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co/",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      }),
    ).toEqual({ url: "https://project.supabase.co", anonKey: "anon-key" });
    expect(
      readSupabasePublicConfig({
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55421",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
      }),
    ).toEqual({ url: "http://127.0.0.1:55421", anonKey: "sb_publishable_x" });
  });

  it("returns null when URL or public key is missing and never uses the service role key", () => {
    expect(readSupabasePublicConfig({})).toBeNull();
    expect(readSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: "http://x" })).toBeNull();
    expect(
      readSupabasePublicConfig({
        NEXT_PUBLIC_SUPABASE_URL: "http://x",
        SUPABASE_SERVICE_ROLE_KEY: "secret",
        SUPABASE_SECRET_KEY: "secret2",
      }),
    ).toBeNull();
    const config = readSupabasePublicConfig({
      NEXT_PUBLIC_SUPABASE_URL: "http://x",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "secret",
    });
    expect(config?.anonKey).toBe("anon");
  });
});
