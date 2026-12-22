// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_OUT_MESSAGES } from "@/lib/auth/errors";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  signOutAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: vi.fn() }),
}));
vi.mock("@/app/login/actions", () => ({
  signOutAction: (...args: unknown[]) => mocks.signOutAction(...args),
}));

import { SignOutButton } from "@/components/shell/SignOutButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root | null = null;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
    await Promise.resolve();
  });
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
}

beforeEach(() => {
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.signOutAction.mockReset();
  mocks.signOutAction.mockResolvedValue({ ok: true });
  setOnline(true);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

describe("SignOutButton offline guard (#1123)", () => {
  it("does not pretend to sign out while offline and explains that a connection is needed", async () => {
    setOnline(false);
    render(<SignOutButton testId="shell-sign-out" navigate={mocks.replace} />);

    await click(byTestId("shell-sign-out")!);

    expect(mocks.signOutAction).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    const error = byTestId("shell-sign-out-error")!;
    expect(error).not.toBeNull();
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe(SIGN_OUT_MESSAGES.offline);
    expect(error.textContent).toContain("still signed in");
    const button = byTestId("shell-sign-out") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain("Sign out");
    expect(button.getAttribute("aria-describedby")).toBe(error.id);
  });

  it("stays on the page with a connection error when the server action rejects", async () => {
    mocks.signOutAction.mockRejectedValue(new Error("Failed to fetch"));
    render(<SignOutButton testId="shell-sign-out" navigate={mocks.replace} />);

    await click(byTestId("shell-sign-out")!);

    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    const error = byTestId("shell-sign-out-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe(SIGN_OUT_MESSAGES.failed);
    expect(error.textContent).toContain("still signed in");
    expect((byTestId("shell-sign-out") as HTMLButtonElement).disabled).toBe(false);
  });

  it("treats an unsuccessful sign-out result as a failure and keeps the session", async () => {
    mocks.signOutAction.mockResolvedValue({ ok: false });
    render(<SignOutButton testId="account-sign-out" redirectTo="/" navigate={mocks.replace} />);

    await click(byTestId("account-sign-out")!);

    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(byTestId("account-sign-out-error")?.textContent).toBe(SIGN_OUT_MESSAGES.failed);
  });

  it("clears the offline error and signs out once a connection is back", async () => {
    setOnline(false);
    render(<SignOutButton testId="shell-sign-out" navigate={mocks.replace} />);
    await click(byTestId("shell-sign-out")!);
    expect(byTestId("shell-sign-out-error")).not.toBeNull();

    setOnline(true);
    await click(byTestId("shell-sign-out")!);

    expect(mocks.signOutAction).toHaveBeenCalledTimes(1);
    expect(mocks.replace).toHaveBeenCalledWith("/");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(byTestId("shell-sign-out-error")).toBeNull();
  });

  it("shows the pending state while signing out and redirects to the configured path", async () => {
    let resolveAction: (value: { ok: boolean }) => void = () => {};
    const pending = new Promise<{ ok: boolean }>((resolve) => {
      resolveAction = resolve;
    });
    mocks.signOutAction.mockReturnValue(pending);
    render(<SignOutButton testId="shell-sign-out" redirectTo="/login" navigate={mocks.replace} />);
    const button = byTestId("shell-sign-out") as HTMLButtonElement;

    await click(button);

    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toContain("Signing out…");

    await act(async () => {
      resolveAction({ ok: true });
      await pending;
    });
    expect(mocks.replace).toHaveBeenCalledWith("/login");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect((byTestId("shell-sign-out") as HTMLButtonElement).disabled).toBe(false);
  });
});
