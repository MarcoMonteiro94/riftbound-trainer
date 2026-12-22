// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  submitFeedbackRequest: vi.fn(),
  uploadFeedbackScreenshot: vi.fn(),
}));

vi.mock("@/lib/feedback-api", () => ({
  submitFeedbackRequest: api.submitFeedbackRequest,
}));
vi.mock("@/lib/feedback-upload", () => ({
  uploadFeedbackScreenshot: api.uploadFeedbackScreenshot,
}));

const { FeedbackDialog } = await import("@/components/feedback/feedback-dialog");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  api.submitFeedbackRequest.mockReset();
  api.uploadFeedbackScreenshot.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function HiddenOpener() {
  const wrapper = document.createElement("div");
  const button = document.createElement("button");
  button.textContent = "Report a bug";
  wrapper.append(button);
  return { wrapper, button };
}

function hide(element: HTMLElement) {
  element.style.display = "none";
}

describe("#1235 focus returns to a visible control", () => {
  it("falls back to a visible control when the opener is hidden and Close is pressed", () => {
    const hidden = HiddenOpener();
    const fallback = document.createElement("button");
    fallback.textContent = "Menu";
    document.body.append(hidden.wrapper, fallback);
    hidden.button.focus();
    hide(hidden.wrapper);
    expect(document.activeElement).toBe(hidden.button);

    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <FeedbackDialog
          open={open}
          onClose={() => setOpen(false)}
          defaultType="bug"
          returnFocusFallbackRef={{ current: fallback }}
        />
      );
    }

    act(() => root.render(<Host />));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-testid="feedback-title"]'));

    act(() => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Close dialog"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(fallback);
  });

  it("uses the fallback on Escape and Cancel and never leaves focus on BODY", () => {
    const hidden = HiddenOpener();
    const fallback = document.createElement("button");
    fallback.textContent = "Menu";
    document.body.append(hidden.wrapper, fallback);
    hidden.button.focus();
    hide(hidden.wrapper);

    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button
            type="button"
            data-testid="reopen"
            onClick={() => {
              hidden.wrapper.style.display = "";
              hidden.button.focus();
              hide(hidden.wrapper);
              setOpen(true);
            }}
          >
            Reopen
          </button>
          <FeedbackDialog
            open={open}
            onClose={() => setOpen(false)}
            returnFocusFallbackRef={{ current: fallback }}
          />
        </>
      );
    }

    act(() => root.render(<Host />));
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(fallback);

    act(() => document.querySelector<HTMLButtonElement>('[data-testid="reopen"]')!.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="feedback-cancel"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(fallback);

    hidden.wrapper.remove();
    fallback.remove();
  });

  it("restores the fallback after closing the sent success view", async () => {
    const hidden = HiddenOpener();
    const fallback = document.createElement("button");
    fallback.textContent = "Menu";
    document.body.append(hidden.wrapper, fallback);
    hidden.button.focus();
    hide(hidden.wrapper);
    api.submitFeedbackRequest.mockResolvedValue({ id: "sent-id" });

    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <FeedbackDialog
          open={open}
          onClose={() => setOpen(false)}
          defaultType="bug"
          returnFocusFallbackRef={{ current: fallback }}
        />
      );
    }

    act(() => root.render(<Host />));
    act(() => {
      setValue(document.querySelector<HTMLInputElement>('[data-testid="feedback-title"]')!, "Bug");
      setValue(
        document.querySelector<HTMLTextAreaElement>('[data-testid="feedback-description"]')!,
        "Details",
      );
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="feedback-submit"]')!.click();
    });
    await flush();
    expect(document.querySelector('[data-testid="feedback-sent"]')).not.toBeNull();
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="feedback-sent-close"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(fallback);
  });
});

describe("#1237 the modal locks document scroll", () => {
  it("locks html/body while open, prevents backdrop wheel/touch, and restores the scroll position", () => {
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const originalScrollTo = window.scrollTo;
    let scrollY = 300;
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
    const scrollTo = vi.fn((_x: number, next: number) => {
      scrollY = next;
    });
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    document.documentElement.style.overflow = "scroll";
    try {
      act(() => root.render(<FeedbackDialog open onClose={vi.fn()} />));
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(document.body.style.overflow).toBe("hidden");
      expect(document.body.style.position).toBe("fixed");
      expect(document.body.style.top).toBe("-300px");

      const backdrop = document.querySelector<HTMLElement>("[data-feedback-portal]")!;
      const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 600 });
      backdrop.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(true);
      const touch = new Event("touchmove", { bubbles: true, cancelable: true });
      backdrop.dispatchEvent(touch);
      expect(touch.defaultPrevented).toBe(true);

      act(() => root.unmount());
      expect(document.documentElement.style.overflow).toBe("scroll");
      expect(document.body.style.overflow).toBe("");
      expect(document.body.style.position).toBe("");
      expect(document.body.style.top).toBe("");
      expect(scrollTo).toHaveBeenCalledWith(0, 300);
      root = createRoot(container);
    } finally {
      if (originalScrollY) Object.defineProperty(window, "scrollY", originalScrollY);
      else delete (window as unknown as { scrollY?: number }).scrollY;
      window.scrollTo = originalScrollTo;
      document.documentElement.style.overflow = "";
    }
  });
});
