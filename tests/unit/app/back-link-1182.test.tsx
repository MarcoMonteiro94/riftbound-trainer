// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_URL_KEY } from "@/app/cards/library-url";
import { BackLink } from "@/app/cards/[slug]/back-link";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
const navigateTo = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/offline/navigation", () => ({
  navigateTo: (...args: unknown[]) => navigateTo(...args),
}));

let host: HTMLElement;
let root: Root;

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
}

beforeEach(() => {
  sessionStorage.clear();
  push.mockReset();
  navigateTo.mockReset();
  setOnline(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<BackLink />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("card detail BackLink (#1182)", () => {
  it("opts out of the offline intercept and returns to the saved library search", () => {
    sessionStorage.setItem(LIBRARY_URL_KEY, "/cards?q=Flash");
    const link = host.querySelector<HTMLAnchorElement>('[data-testid="back-to-library"]')!;
    expect(link.hasAttribute("data-no-offline-intercept")).toBe(true);

    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      link.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(navigateTo).toHaveBeenCalledWith(expect.objectContaining({ push }), "/cards?q=Flash");
  });

  it("falls back to the plain library when there is no saved search", () => {
    const link = host.querySelector<HTMLAnchorElement>('[data-testid="back-to-library"]')!;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      link.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(navigateTo).toHaveBeenCalledWith(expect.objectContaining({ push }), "/cards");
  });
});
