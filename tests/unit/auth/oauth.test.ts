import { describe, expect, it, vi } from "vitest";
import {
  classifyOAuthCallbackError,
  GOOGLE_OAUTH_MESSAGES,
  INVITE_ONLY_MESSAGE,
  oauthCallbackErrorCode,
  oauthCallbackErrorMessage,
} from "@/lib/auth/errors";
import { googleCallbackUrl, googleProviderStatus, oauthLoginErrorUrl } from "@/lib/auth/oauth";
import { displayNameForAccount, displayNameFromMetadata } from "@/lib/auth/user-metadata";

const config = { url: "https://project.supabase.co", anonKey: "public-anon-key" };

function fakeFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return vi.fn(async () =>
    Response.json(body, { status: init.status ?? (init.ok === false ? 500 : 200) }),
  ) as unknown as typeof fetch;
}

describe("googleProviderStatus", () => {
  it("reads GET /auth/v1/settings with the public key and detects google true/false", async () => {
    const enabledFetch = fakeFetch({ external: { email: true, google: true } });
    await expect(googleProviderStatus(config, enabledFetch)).resolves.toBe("enabled");
    expect(enabledFetch).toHaveBeenCalledWith(
      "https://project.supabase.co/auth/v1/settings",
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
        headers: expect.objectContaining({
          apikey: "public-anon-key",
          Authorization: "Bearer public-anon-key",
        }),
      }),
    );

    const disabledFetch = fakeFetch({ external: { email: true, google: false } });
    await expect(googleProviderStatus(config, disabledFetch)).resolves.toBe("disabled");
  });

  it("reports unavailable on network errors, non-2xx, malformed bodies or unknown flags", async () => {
    const failing = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await expect(googleProviderStatus(config, failing)).resolves.toBe("unavailable");
    await expect(googleProviderStatus(config, fakeFetch({}, { ok: false }))).resolves.toBe(
      "unavailable",
    );
    await expect(googleProviderStatus(config, fakeFetch({ external: {} }))).resolves.toBe(
      "unavailable",
    );
    await expect(
      googleProviderStatus(config, fakeFetch({ external: { google: "yes" } })),
    ).resolves.toBe("unavailable");
    await expect(googleProviderStatus(config, fakeFetch(null))).resolves.toBe("unavailable");
  });
});

describe("OAuth redirect helpers", () => {
  it("builds the callback URL with a safe internal next path", () => {
    expect(googleCallbackUrl("https://riftbound.prizecard.app", "/decks")).toBe(
      "https://riftbound.prizecard.app/auth/callback?next=%2Fdecks",
    );
    const withQuery = new URL(
      googleCallbackUrl(new URL("http://localhost:3100"), "/decks/abc?add=Incinerate#top"),
    );
    expect(withQuery.origin).toBe("http://localhost:3100");
    expect(withQuery.pathname).toBe("/auth/callback");
    expect(withQuery.searchParams.get("next")).toBe("/decks/abc?add=Incinerate#top");

    expect(
      new URL(googleCallbackUrl("http://localhost:3100", "//evil.example")).searchParams.get(
        "next",
      ),
    ).toBe("/");
  });

  it("builds login error URLs with known codes and never an external next", () => {
    const internal = oauthLoginErrorUrl("http://localhost:3100", "cancelled", "/online");
    expect(internal.toString()).toBe(
      "http://localhost:3100/login?authError=cancelled&next=%2Fonline",
    );
    const fallback = oauthLoginErrorUrl("http://localhost:3100", "missing_code", "//evil.example");
    expect(fallback.searchParams.get("authError")).toBe("missing_code");
    expect(fallback.searchParams.has("next")).toBe(false);
    expect(fallback.origin).toBe("http://localhost:3100");
  });
});

describe("OAuth callback errors", () => {
  it("classifies missing code, provider errors, cancellation and exchange failures", () => {
    expect(classifyOAuthCallbackError({ code: "" })).toBe("missing_code");
    expect(classifyOAuthCallbackError({ code: "abc" })).toBeNull();
    expect(classifyOAuthCallbackError({ code: "abc", error: "access_denied" })).toBe("cancelled");
    expect(
      classifyOAuthCallbackError({
        error: "access_denied",
        errorCode: "signup_disabled",
        errorDescription: "Signups not allowed for this instance",
      }),
    ).toBe("invite_only");
    expect(
      classifyOAuthCallbackError({ errorDescription: "Signups not allowed for this instance" }),
    ).toBe("invite_only");
    expect(
      classifyOAuthCallbackError({
        error: "server_error",
        errorCode: "validation_failed",
        errorDescription: "Unsupported provider: provider is not enabled",
      }),
    ).toBe("provider_disabled");
    expect(
      classifyOAuthCallbackError({ errorCode: "provider_disabled", error: "provider disabled" }),
    ).toBe("provider_disabled");
    expect(
      classifyOAuthCallbackError({
        error: "invalid flow state: code verifier not found",
      }),
    ).toBe("expired");
    expect(classifyOAuthCallbackError({ errorCode: "flow_state_code_verifier_mismatch" })).toBe(
      "expired",
    );
    expect(classifyOAuthCallbackError({ errorDescription: "unexpected upstream failure" })).toBe(
      "failed",
    );
  });

  it("maps codes to fixed English messages and rejects unknown query values", () => {
    expect(oauthCallbackErrorMessage("missing_code")).toBe(GOOGLE_OAUTH_MESSAGES.missingCode);
    expect(oauthCallbackErrorMessage("cancelled")).toBe(GOOGLE_OAUTH_MESSAGES.cancelled);
    expect(oauthCallbackErrorMessage("invite_only")).toBe(INVITE_ONLY_MESSAGE);
    expect(oauthCallbackErrorMessage("invite_only")).toBe(
      "This site is invite-only. Ask the owner for an invite, then sign in with the invited Google account.",
    );
    expect(oauthCallbackErrorMessage("provider_disabled")).toBe(
      GOOGLE_OAUTH_MESSAGES.providerDisabled,
    );
    expect(oauthCallbackErrorMessage("expired")).toBe(GOOGLE_OAUTH_MESSAGES.expired);
    expect(oauthCallbackErrorMessage("failed")).toBe(GOOGLE_OAUTH_MESSAGES.failed);
    expect(oauthCallbackErrorMessage("accounts_unavailable")).toContain("Accounts are unavailable");

    expect(oauthCallbackErrorCode("provider_disabled")).toBe("provider_disabled");
    expect(oauthCallbackErrorCode("<script>alert(1)</script>")).toBeNull();
    expect(oauthCallbackErrorCode("boom inside postgres")).toBeNull();
    expect(oauthCallbackErrorCode(undefined)).toBeNull();
    expect(oauthCallbackErrorCode(["cancelled"])).toBeNull();
  });
});

describe("displayNameFromMetadata", () => {
  it("prefers display_name, then Google full_name/name, and trims blanks", () => {
    expect(displayNameFromMetadata({ display_name: "Marco", full_name: "Other" })).toBe("Marco");
    expect(displayNameFromMetadata({ full_name: "Google Player", name: "Google" })).toBe(
      "Google Player",
    );
    expect(displayNameFromMetadata({ full_name: "   ", name: "Google Name" })).toBe("Google Name");
    expect(displayNameFromMetadata({ display_name: "" })).toBeNull();
    expect(displayNameFromMetadata(null)).toBeNull();
    expect(displayNameFromMetadata("not-an-object")).toBeNull();
  });
});

describe("displayNameForAccount", () => {
  it("prefers the profile name, then metadata, then the e-mail prefix, then Player", () => {
    expect(
      displayNameForAccount({
        profileName: "Marco",
        userName: "Metadata",
        email: "player@riftbound.gg",
      }),
    ).toBe("Marco");
    expect(
      displayNameForAccount({ profileName: "  ", userName: "Player One", email: "p@x.co" }),
    ).toBe("Player One");
    expect(displayNameForAccount({ profileName: null, userName: null, email: "p@x.co" })).toBe("p");
    expect(displayNameForAccount({ profileName: " ", userName: "", email: null })).toBe("Player");
  });
});
