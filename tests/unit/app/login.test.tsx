// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_OAUTH_MESSAGES } from "@/lib/auth/errors";
import type { AuthActionResult, GoogleAuthStartResult } from "@/lib/auth/types";
import { LOGIN_NOTICES, isLoginFormEmpty, validateLoginFields } from "@/app/login/login-validation";
import { LoginScreen, type LoginScreenProps } from "@/app/login/login-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));

let root: Root | null = null;
let host: HTMLElement;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const byId = (id: string) => host.querySelector(`#${id}`) as HTMLElement | null;

function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const click = (el: HTMLElement) => act(async () => el.click());

const signedIn: AuthActionResult = { ok: true, status: "signed_in", next: "/decks" };
const googleUrl = "http://auth.local/authorize?provider=google";

function screen(overrides: Partial<LoginScreenProps> = {}) {
  const signInAction = vi.fn(async () => signedIn);
  const startGoogleAuthAction = vi.fn(async (): Promise<GoogleAuthStartResult> => ({
    ok: true,
    url: googleUrl,
  }));
  const navigateTo = vi.fn();
  render(
    <LoginScreen
      nextPath="/decks"
      signInAction={signInAction}
      startGoogleAuthAction={startGoogleAuthAction}
      navigateTo={navigateTo}
      {...overrides}
    />,
  );
  return { signInAction, startGoogleAuthAction, navigateTo };
}

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  vi.useRealTimers();
});

describe("login validation", () => {
  it("requires an email and a password of at least 8 characters", () => {
    expect(validateLoginFields("", "")).toEqual({
      email: "Enter your email address.",
      password: "Enter your password.",
    });
    expect(validateLoginFields("not-an-email", "short")).toEqual({
      email: "Enter a valid email address.",
      password: "Password must be at least 8 characters.",
    });
    expect(validateLoginFields(" marco@riftbound.gg ", "correcthorse")).toEqual({});
  });

  it("treats either empty field as an empty form", () => {
    expect(isLoginFormEmpty("", "secret12")).toBe(true);
    expect(isLoginFormEmpty("marco@riftbound.gg", "")).toBe(true);
    expect(isLoginFormEmpty("   ", "secret12")).toBe(true);
    expect(isLoginFormEmpty("marco@riftbound.gg", "secret12")).toBe(false);
  });
});

describe("LoginScreen", () => {
  it("renders one centered column with the brand, Invite only and the fan notice (#1307)", () => {
    screen();
    expect(byTestId("login-screen")).not.toBeNull();
    expect(byTestId("login-brand")!.textContent).toContain("RIFTBOUND");
    expect(byTestId("login-invite-only")!.textContent).toBe("Invite only");
    expect(byTestId("login-fan-notice")!.textContent).toContain("fan-made");
    expect(byTestId("login-fan-notice")!.textContent).toContain("not affiliated");
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");
    expect(byTestId("login-art")).toBeNull();
    expect(byTestId("login-back")).toBeNull();
    expect(host.querySelectorAll("img")).toHaveLength(0);
    const text = host.textContent ?? "";
    expect(text).not.toMatch(/cards indexed|starter decks|One account for every mode/);
    expect(text).not.toContain("Back to home");
    expect(text).not.toMatch(/Create account|Create free account|Sign up|Sign up/);
  });

  it("starts with the empty form disabled and the email focused", () => {
    screen();
    const email = byId("login-email") as HTMLInputElement;
    const submit = byTestId("login-submit") as HTMLButtonElement;
    expect(document.activeElement).toBe(email);
    expect(submit.disabled).toBe(true);

    type(email, "marco@riftbound.gg");
    expect(submit.disabled).toBe(true);

    type(byId("login-password") as HTMLInputElement, "correcthorse");
    expect(submit.disabled).toBe(false);

    type(email, "");
    expect(submit.disabled).toBe(true);
  });

  it("shows and hides the password", async () => {
    screen();
    const password = byId("login-password") as HTMLInputElement;
    const toggle = byTestId("login-show-password") as HTMLButtonElement;
    expect(password.type).toBe("password");
    expect(toggle.getAttribute("aria-label")).toBe("Show password");
    await click(toggle);
    expect(password.type).toBe("text");
    expect(toggle.getAttribute("aria-label")).toBe("Hide password");
    await click(toggle);
    expect(password.type).toBe("password");
  });

  it("shows validation errors with aria-invalid and never calls the action", async () => {
    const { signInAction } = screen();
    type(byId("login-email") as HTMLInputElement, "not-an-email");
    type(byId("login-password") as HTMLInputElement, "short");
    await click(byTestId("login-submit")!);

    const email = byId("login-email") as HTMLInputElement;
    const password = byId("login-password") as HTMLInputElement;
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(password.getAttribute("aria-invalid")).toBe("true");
    expect(byTestId("login-email-error")!.textContent).toContain("Enter a valid email address.");
    expect(byTestId("login-password-error")!.textContent).toContain(
      "Password must be at least 8 characters.",
    );
    expect(byTestId("login-notice")).toBeNull();
    expect(signInAction).not.toHaveBeenCalled();

    type(email, "marco@riftbound.gg");
    expect(byTestId("login-email-error")).toBeNull();
  });

  it("shows loading, submits credentials and redirects to the safe next path", async () => {
    let resolveAction: (value: AuthActionResult) => void = () => {};
    const pending = new Promise<AuthActionResult>((resolve) => {
      resolveAction = resolve;
    });
    const signInAction = vi.fn(() => pending);
    screen({ signInAction });
    type(byId("login-email") as HTMLInputElement, "  marco@riftbound.gg ");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);

    const submit = byTestId("login-submit") as HTMLButtonElement;
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.textContent).toContain("Signing in…");
    expect(submit.disabled).toBe(true);
    expect(signInAction).toHaveBeenCalledWith({
      email: "marco@riftbound.gg",
      password: "correcthorse",
      next: "/decks",
      keepSignedIn: true,
    });

    await act(async () => {
      resolveAction(signedIn);
      await pending;
    });
    expect(replace).toHaveBeenCalledWith("/decks");
    expect(refresh).toHaveBeenCalled();
  });

  it("sends the unchecked Keep me signed in choice to sign in and Google", async () => {
    const { signInAction, startGoogleAuthAction } = screen();
    const keep = byTestId("login-keep-signed-in") as HTMLInputElement;
    expect(keep.checked).toBe(true);
    await click(keep);
    expect(keep.checked).toBe(false);

    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);
    expect(signInAction).toHaveBeenCalledWith({
      email: "marco@riftbound.gg",
      password: "correcthorse",
      next: "/decks",
      keepSignedIn: false,
    });

    await click(byTestId("login-google")!);
    expect(startGoogleAuthAction).toHaveBeenCalledWith({ next: "/decks", keepSignedIn: false });
  });

  it("shows a clear auth error and clears it on edit", async () => {
    const signInAction = vi.fn(async (): Promise<AuthActionResult> => ({
      ok: false,
      error: "Incorrect email or password.",
    }));
    screen({ signInAction });
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "wronghorse");
    await click(byTestId("login-submit")!);

    const error = byTestId("login-auth-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Incorrect email or password.");
    expect((byTestId("login-submit") as HTMLButtonElement).disabled).toBe(false);
    expect(replace).not.toHaveBeenCalled();

    type(byId("login-password") as HTMLInputElement, "correcthorse");
    expect(byTestId("login-auth-error")).toBeNull();
  });

  it("shows server field errors under the matching fields", async () => {
    const signInAction = vi.fn(async (): Promise<AuthActionResult> => ({
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { password: "Password must be at least 8 characters." },
    }));
    screen({ signInAction });
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "longenough");
    await click(byTestId("login-submit")!);
    expect(byTestId("login-password-error")!.textContent).toContain(
      "Password must be at least 8 characters.",
    );
    expect(byTestId("login-auth-error")!.textContent).toContain("Check the highlighted fields.");
  });

  it("offers only sign-in with no signup tab, link or form", () => {
    screen();
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(byTestId("login-mode-signin")).toBeNull();
    expect(byTestId("login-mode-create")).toBeNull();
    expect(byTestId("login-switch")).toBeNull();
    const text = host.textContent ?? "";
    expect(text).not.toMatch(/create (an )?account|sign up|creating account/i);
    expect(byTestId("login-submit")!.textContent).toContain("Sign in to the archive");
  });

  it("starts Google OAuth with loading state and navigates to the returned URL", async () => {
    let resolveStart: (value: GoogleAuthStartResult) => void = () => {};
    const pending = new Promise<GoogleAuthStartResult>((resolve) => {
      resolveStart = resolve;
    });
    const startGoogleAuthAction = vi.fn(() => pending);
    const { navigateTo } = screen({ startGoogleAuthAction });
    await click(byTestId("login-google")!);

    const google = byTestId("login-google") as HTMLButtonElement;
    expect(google.getAttribute("aria-busy")).toBe("true");
    expect(google.textContent).toContain("Redirecting to Google…");
    expect(google.disabled).toBe(true);
    expect(startGoogleAuthAction).toHaveBeenCalledWith({ next: "/decks", keepSignedIn: true });

    await act(async () => {
      resolveStart({ ok: true, url: googleUrl });
      await pending;
    });
    expect(navigateTo).toHaveBeenCalledWith(googleUrl);
    expect(google.disabled).toBe(false);
  });

  it("shows a clear alert when starting Google OAuth fails", async () => {
    const startGoogleAuthAction = vi.fn(async (): Promise<GoogleAuthStartResult> => ({
      ok: false,
      error: GOOGLE_OAUTH_MESSAGES.providerDisabled,
    }));
    const { navigateTo } = screen({ startGoogleAuthAction });
    await click(byTestId("login-google")!);
    const error = byTestId("login-auth-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain(GOOGLE_OAUTH_MESSAGES.providerDisabled);
    expect(navigateTo).not.toHaveBeenCalled();
    expect((byTestId("login-google") as HTMLButtonElement).disabled).toBe(false);
  });

  it("disables Google with a clear status when the provider is off", async () => {
    const { startGoogleAuthAction } = screen({ googleStatus: "disabled" });
    const google = byTestId("login-google") as HTMLButtonElement;
    expect(google.disabled).toBe(true);
    expect(google.getAttribute("aria-describedby")).toBe("login-google-status");
    const status = byTestId("login-google-status")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain(GOOGLE_OAUTH_MESSAGES.providerDisabled);
    await click(google);
    expect(startGoogleAuthAction).not.toHaveBeenCalled();
  });

  it("shows the unavailable Google status when provider settings cannot be read", () => {
    screen({ googleStatus: "unavailable" });
    const google = byTestId("login-google") as HTMLButtonElement;
    expect(google.disabled).toBe(true);
    expect(byTestId("login-google-status")!.textContent).toContain(
      GOOGLE_OAUTH_MESSAGES.unavailable,
    );
  });

  it("shows a callback error from the URL and clears it on edit", async () => {
    screen({ initialError: GOOGLE_OAUTH_MESSAGES.cancelled });
    const error = byTestId("login-auth-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain(GOOGLE_OAUTH_MESSAGES.cancelled);
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    expect(byTestId("login-auth-error")).toBeNull();
  });

  it("answers Forgot password with an honest notice", async () => {
    screen();
    await click(byTestId("login-forgot")!);
    expect(byTestId("login-notice")!.textContent).toContain(LOGIN_NOTICES.recovery);
  });

  it("clears the notice and auth error when the form is edited", async () => {
    const signInAction = vi.fn(async (): Promise<AuthActionResult> => ({
      ok: false,
      error: "Incorrect email or password.",
    }));
    screen({ signInAction });
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "wronghorse");
    await click(byTestId("login-submit")!);
    expect(byTestId("login-auth-error")).not.toBeNull();
    type(byId("login-email") as HTMLInputElement, "m");
    expect(byTestId("login-auth-error")).toBeNull();
    await click(byTestId("login-forgot")!);
    expect(byTestId("login-notice")).not.toBeNull();
    type(byId("login-email") as HTMLInputElement, "m2");
    expect(byTestId("login-notice")).toBeNull();
  });
});
