import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  revalidatePath: vi.fn(),
  clearCookies: vi.fn(),
  configured: true,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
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
    },
  }),
  clearSupabaseAuthCookies: mocks.clearCookies,
}));

const { signInAction, signOutAction, signUpAction } = await import("@/app/login/actions");

beforeEach(() => {
  mocks.signInWithPassword.mockReset();
  mocks.signUp.mockReset();
  mocks.signOut.mockReset();
  mocks.revalidatePath.mockReset();
  mocks.clearCookies.mockReset();
  mocks.configured = true;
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

  it("sign out always clears cookies and revalidates even on network failure", async () => {
    mocks.signOut.mockRejectedValue(new Error("offline"));
    await expect(signOutAction()).resolves.toEqual({ ok: true });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});
