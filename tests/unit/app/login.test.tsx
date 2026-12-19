// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOGIN_NOTICES, isLoginFormEmpty, validateLoginFields } from "@/app/login/login-validation";
import { LoginScreen } from "@/app/login/login-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function screen() {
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
    />,
  );
}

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
    expect(host.textContent).toContain("Local play, no account");
    expect(host.querySelector("h1")!.textContent).toBe("Sign in");
    expect(byTestId("login-back")!.getAttribute("href")).toBe("/");
    expect(byTestId("login-guest")!.getAttribute("href")).toBe("/play");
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

  it("shows validation errors with aria-invalid and no notice", async () => {
    screen();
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

    type(email, "marco@riftbound.gg");
    expect(byTestId("login-email-error")).toBeNull();
  });

  it("validates, shows the loading state and then the honest sign-in notice", async () => {
    vi.useFakeTimers();
    screen();
    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);

    const submit = byTestId("login-submit") as HTMLButtonElement;
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.textContent).toContain("Signing in…");
    expect(submit.disabled).toBe(true);
    expect(byTestId("login-notice")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(600);
    });

    const notice = byTestId("login-notice")!;
    expect(notice.textContent).toContain(LOGIN_NOTICES.signin);
    expect(byTestId("login-notice-cta")!.getAttribute("href")).toBe("/play");
    expect(submit.disabled).toBe(false);
  });

  it("switches to create account and shows its own honest notice", async () => {
    vi.useFakeTimers();
    screen();
    await click(byTestId("login-mode-create")!);
    expect(host.querySelector("h1")!.textContent).toBe("Create account");
    expect(byTestId("login-mode-create")!.getAttribute("aria-selected")).toBe("true");
    expect(byTestId("login-submit")!.textContent).toContain("Create account");

    type(byId("login-email") as HTMLInputElement, "marco@riftbound.gg");
    type(byId("login-password") as HTMLInputElement, "correcthorse");
    await click(byTestId("login-submit")!);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(byTestId("login-notice")!.textContent).toContain(LOGIN_NOTICES.create);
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

  it("keeps Google sign-in honest too", async () => {
    vi.useFakeTimers();
    screen();
    await click(byTestId("login-google")!);
    expect(byTestId("login-google")!.getAttribute("aria-busy")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(byTestId("login-notice")!.textContent).toContain(LOGIN_NOTICES.google);
    expect(byTestId("login-notice-cta")!.getAttribute("href")).toBe("/play");
  });

  it("answers Forgot password with an honest placeholder", async () => {
    screen();
    await click(byTestId("login-forgot")!);
    expect(byTestId("login-notice")!.textContent).toContain(LOGIN_NOTICES.recovery);
  });

  it("clears the notice when the form is edited", async () => {
    screen();
    await click(byTestId("login-forgot")!);
    expect(byTestId("login-notice")).not.toBeNull();
    type(byId("login-email") as HTMLInputElement, "m");
    expect(byTestId("login-notice")).toBeNull();
  });
});
