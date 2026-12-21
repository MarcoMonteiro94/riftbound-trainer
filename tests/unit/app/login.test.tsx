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
  const signUpAction = vi.fn(async () => signedIn);
  const startGoogleAuthAction = vi.fn(async (): Promise<GoogleAuthStartResult> => ({
    ok: true,
    url: googleUrl,
  }));
  const navigateTo = vi.fn();
  render(
    <LoginScreen
      artCards={[
        { name: "Annie - Dark Child", imageUrl: null },
        { name: "Incinerate", imageUrl: null },
        { name: "Pouty Poro", imageUrl: null },
        { name: "Flash", imageUrl: null },
        { name: "Firestorm", imageUrl: null },
      ]}
      cardCount={927}
      starterDeckCount={2}
      nextPath="/decks"
      signInAction={signInAction}
      signUpAction={signUpAction}
      startGoogleAuthAction={startGoogleAuthAction}
      navigateTo={navigateTo}
      {...overrides}
    />,
  );
  return { signInAction, signUpAction, startGoogleAuthAction, navigateTo };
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
  it("renders the split screen with real facts and the shell off", () => {
    screen();
    expect(byTestId("login-screen")).not.toBeNull();
    expect(byTestId("login-art")!.querySelectorAll('[data-testid="login-art-card"]')).toHaveLength(
      5,
    );
    expect(host.textContent).toContain("927");
    expect(host.textContent).toContain("cards indexed");
    expect(host.textContent).toContain("2");
    expect(host.textContent).toContain("starter decks");
    expect(host.textContent).toContain("One account for every mode");
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");
    expect(byTestId("login-back")!.getAttribute("href")).toBe("/");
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

  it("switches to create account and calls sign up; confirmation shows the notice", async () => {
    const signUpAction = vi.fn(async (): Promise<AuthActionResult> => ({
      ok: true,
      status: "confirm_email",
      message: "Check your email to confirm your account, then sign in.",
    }));
    screen({ signUpAction });
    await click(byTestId("login-mode-create")!);
    expect(host.querySelector("h1")!.textContent).toBe("Create account");
    expect(byTestId("login-mode-create")!.getAttribute("aria-selected")).toBe("true");
    expect(byTestId("login-submit")!.textContent).toContain("Create account");

    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);
    expect(signUpAction).toHaveBeenCalledWith({
      email: "marco@riftbound.gg",
      password: "correcthorse",
      next: "/decks",
      keepSignedIn: true,
    });
    expect(byTestId("login-notice")!.textContent).toContain(
      "Check your email to confirm your account",
    );
    expect(byTestId("login-notice-cta")!.getAttribute("href")).toBe("/");
    expect(replace).not.toHaveBeenCalled();
  });

  it("redirects after a successful sign up with a session", async () => {
    screen();
    await click(byTestId("login-mode-create")!);
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);
    expect(replace).toHaveBeenCalledWith("/decks");
    expect(refresh).toHaveBeenCalled();
  });

  it("moves focus and selection between tabs with arrows, Home and End", async () => {
    screen();
    const signin = byTestId("login-mode-signin")!;
    const create = byTestId("login-mode-create")!;
    signin.focus();

    await act(async () => {
      signin.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(document.activeElement).toBe(create);
    expect(create.getAttribute("aria-selected")).toBe("true");
    expect(signin.getAttribute("aria-selected")).toBe("false");
    expect(create.getAttribute("tabindex")).toBe("0");
    expect(signin.getAttribute("tabindex")).toBe("-1");
    expect(host.querySelector("h1")!.textContent).toBe("Create account");

    await act(async () => {
      create.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(document.activeElement).toBe(signin);
    expect(signin.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");

    await act(async () => {
      signin.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(document.activeElement).toBe(create);
    expect(create.getAttribute("aria-selected")).toBe("true");

    await act(async () => {
      create.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(document.activeElement).toBe(signin);
    expect(signin.getAttribute("aria-selected")).toBe("true");

    await act(async () => {
      signin.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(document.activeElement).toBe(create);
    expect(create.getAttribute("aria-selected")).toBe("true");
  });

  it("activates a tab when clicked and keeps focus on it", async () => {
    screen();
    const signin = byTestId("login-mode-signin")!;
    const create = byTestId("login-mode-create")!;

    create.focus();
    await click(create);
    expect(create.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(create);

    signin.focus();
    await click(signin);
    expect(signin.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");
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
