import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  signInWithOAuth: vi.fn(),
  settingsFetch: vi.fn(),
  revalidatePath: vi.fn(),
  clearCookies: vi.fn(),
  configured: true,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3100", "x-forwarded-proto": "http" }),
}));
vi.mock("@/lib/auth/config", () => ({
  readSupabasePublicConfig: () =>
    mocks.configured ? { url: "http://auth.local", anonKey: "anon" } : null,
}));
vi.mock("@/lib/auth/server", () => ({
  createServerSupabase: async () => ({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signUp: mocks.signUp,
      signOut: mocks.signOut,
      signInWithOAuth: mocks.signInWithOAuth,
    },
  }),
  clearSupabaseAuthCookies: mocks.clearCookies,
}));

const { signInAction, signOutAction, signUpAction, startGoogleAuthAction } =
  await import("@/app/login/actions");

function settings(enabled: boolean) {
  mocks.settingsFetch.mockImplementation(async () =>
    Response.json({ external: { email: true, google: enabled } }),
  );
}

beforeEach(() => {
  mocks.signInWithPassword.mockReset();
  mocks.signUp.mockReset();
  mocks.signOut.mockReset();
  mocks.signInWithOAuth.mockReset();
  mocks.settingsFetch.mockReset();
  mocks.revalidatePath.mockReset();
  mocks.clearCookies.mockReset();
  mocks.configured = true;
  settings(true);
  vi.stubGlobal("fetch", mocks.settingsFetch);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("auth server actions", () => {
  it("rejects malformed input before touching Supabase", async () => {
    const result = await signInAction({ email: "not-an-email", password: "short" });
    expect(result).toMatchObject({
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: {
        email: "Enter a valid email address.",
        password: "Password must be at least 8 characters.",
      },
    });
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("fails clearly when accounts are not configured", async () => {
    mocks.configured = false;
    const result = await signInAction({ email: "a@b.co", password: "correcthorse" });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain("Accounts are unavailable");
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs in, revalidates and returns only a safe internal next path", async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: null });
    await expect(
      signInAction({ email: " marco@riftbound.gg ", password: "correcthorse", next: "/decks" }),
    ).resolves.toEqual({ ok: true, status: "signed_in", next: "/decks" });
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "marco@riftbound.gg",
      password: "correcthorse",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");

    await expect(
      signInAction({
        email: "marco@riftbound.gg",
        password: "correcthorse",
        next: "//evil.example",
      }),
    ).resolves.toEqual({ ok: true, status: "signed_in", next: "/" });
  });

  it("maps Supabase sign-in errors to clear messages", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    await expect(
      signInAction({ email: "marco@riftbound.gg", password: "wronghorse" }),
    ).resolves.toEqual({ ok: false, error: "Incorrect email or password." });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sign up returns the confirmation state when Supabase has no session", async () => {
    mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const result = await signUpAction({ email: "new@riftbound.gg", password: "correcthorse" });
    expect(result).toMatchObject({ ok: true, status: "confirm_email" });
    if (result.ok && result.status === "confirm_email") {
      expect(result.message).toContain("Check your email to confirm your account");
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sign up redirects to next when Supabase returns a session", async () => {
    mocks.signUp.mockResolvedValue({ data: { session: { access_token: "t" } }, error: null });
    await expect(
      signUpAction({ email: "new@riftbound.gg", password: "correcthorse", next: "/decks" }),
    ).resolves.toEqual({ ok: true, status: "signed_in", next: "/decks" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("sign up maps duplicate email and requires 8+ characters", async () => {
    const weak = await signUpAction({ email: "new@riftbound.gg", password: "short" });
    expect(weak).toMatchObject({
      ok: false,
      fieldErrors: { password: "Password must be at least 8 characters." },
    });
    expect(mocks.signUp).not.toHaveBeenCalled();

    mocks.signUp.mockResolvedValue({
      data: { session: null },
      error: { code: "user_already_exists", message: "User already registered" },
    });
    const dup = await signUpAction({ email: "new@riftbound.gg", password: "correcthorse" });
    expect(dup).toMatchObject({ ok: false });
    if (!dup.ok) expect(dup.error).toContain("already exists");
  });

  it("starts Google OAuth with the PKCE redirect URL and safe next path", async () => {
    mocks.signInWithOAuth.mockResolvedValue({
      data: { provider: "google", url: "http://auth.local/authorize?provider=google" },
      error: null,
    });
    await expect(startGoogleAuthAction({ next: "/decks/abc?x=1#top" })).resolves.toEqual({
      ok: true,
      url: "http://auth.local/authorize?provider=google",
    });
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "http://localhost:3100/auth/callback?next=%2Fdecks%2Fabc%3Fx%3D1%23top",
      },
    });
    expect(mocks.settingsFetch).toHaveBeenCalledWith(
      "http://auth.local/auth/v1/settings",
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );

    await startGoogleAuthAction({ next: "https://evil.example/phish" });
    expect(mocks.signInWithOAuth).toHaveBeenLastCalledWith({
      provider: "google",
      options: { redirectTo: "http://localhost:3100/auth/callback?next=%2F" },
    });
  });

  it("fails clearly when Google is disabled, unavailable or accounts are unconfigured", async () => {
    settings(false);
    await expect(startGoogleAuthAction({ next: "/decks" })).resolves.toEqual({
      ok: false,
      error: "Google sign-in isn't enabled yet — use email and password or continue as guest.",
    });
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();

    mocks.settingsFetch.mockRejectedValue(new Error("offline"));
    await expect(startGoogleAuthAction({ next: "/decks" })).resolves.toEqual({
      ok: false,
      error:
        "Google sign-in is unavailable right now — use email and password or continue as guest.",
    });
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();

    mocks.configured = false;
    await expect(startGoogleAuthAction({ next: "/decks" })).resolves.toEqual({
      ok: false,
      error: "Accounts are unavailable right now. Try again later or continue as guest.",
    });
    expect(mocks.settingsFetch).toHaveBeenCalledTimes(2);
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("maps a failed OAuth URL generation to a clear message", async () => {
    mocks.signInWithOAuth.mockResolvedValue({
      data: { provider: "google", url: null },
      error: { message: "boom" },
    });
    await expect(startGoogleAuthAction({ next: "/decks" })).resolves.toEqual({
      ok: false,
      error: "Google sign-in couldn't be completed. Try again or use email and password.",
    });
  });

  it("sign out always clears cookies and revalidates even on network failure", async () => {
    mocks.signOut.mockRejectedValue(new Error("offline"));
    await expect(signOutAction()).resolves.toEqual({ ok: true });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});
