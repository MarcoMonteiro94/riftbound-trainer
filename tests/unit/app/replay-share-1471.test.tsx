// @vitest-environment jsdom
/** #1471: "Copy link" do replay: copia, falha e compartilhamento do aparelho. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReplayScreen } from "@/app/replay/replay-screen";
import { ReplayShare } from "@/app/replay/replay-share";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PATH = "/replay/10000000-0000-4000-8000-000000000001?from=p2";
const LINK = `${window.location.origin}${PATH}`;

let mounted: { host: HTMLElement; root: Root } | null = null;
const writeText = vi.fn();
const share = vi.fn();

function render(node: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  mounted = { host, root };
  act(() => root.render(node));
}
const query = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const button = () => query<HTMLButtonElement>('[data-testid="replay-copy-link"]')!;
const press = async () => {
  await act(async () => void button().click());
};

function pointer(coarse: boolean) {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: coarse && media === "(pointer: coarse)",
  }));
}

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  share.mockReset().mockResolvedValue(undefined);
  pointer(false);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
  document.execCommand = vi.fn(() => false);
});

afterEach(() => {
  act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("replay Copy link (#1471)", () => {
  it("copies the absolute link and says Copied for 2 s", async () => {
    vi.useFakeTimers();
    render(<ReplayShare path={PATH} />);
    expect(button().textContent).toContain("Copy link");
    await press();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(share).not.toHaveBeenCalled();
    expect(button().dataset.state).toBe("copied");
    expect(query('[role="status"]')!.textContent).toBe("Link copied.");
    act(() => void vi.advanceTimersByTime(1999));
    expect(button().dataset.state).toBe("copied");
    act(() => void vi.advanceTimersByTime(1));
    expect(button().dataset.state).toBe("idle");
  });

  it("shows a selectable link when the copy fails, and can close it", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<ReplayShare path={PATH} />);
    await press();
    const input = query<HTMLInputElement>('input[aria-label="Replay link"]')!;
    expect(input.value).toBe(LINK);
    expect(input.readOnly).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.selectionEnd! - input.selectionStart!).toBe(LINK.length);
    await act(async () => void query<HTMLButtonElement>('[aria-label="Close"]')!.click());
    expect(query('input[aria-label="Replay link"]')).toBeNull();
  });

  it("opens the device share sheet on a phone, and canceling is not an error", async () => {
    pointer(true);
    share.mockRejectedValue(new DOMException("canceled", "AbortError"));
    render(<ReplayShare path={PATH} />);
    await press();
    expect(share).toHaveBeenCalledWith({ url: LINK });
    expect(writeText).not.toHaveBeenCalled();
    expect(button().dataset.state).toBe("idle");
    expect(query('input[aria-label="Replay link"]')).toBeNull();
  });

  it("copies when the share sheet fails", async () => {
    pointer(true);
    share.mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    render(<ReplayShare path={PATH} />);
    await press();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(button().dataset.state).toBe("copied");
  });
});

describe("replay screen for a reader who did not play (#1471)", () => {
  it("asks for the shared seat and stays in 'no replay' when the detail is not theirs", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return new Response("{}", { status: 404 });
    });
    render(<ReplayScreen source={{ kind: "online", matchId: "abc", from: "p2" }} backHref="/" />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(calls).toEqual(["/api/me/matches/abc/replay?from=p2", "/api/me/matches/abc"]);
    expect(query('[data-testid="replay-gone"]')).not.toBeNull();
    expect(query('[data-testid="replay-failed"]')).toBeNull();
    const back = query<HTMLAnchorElement>('[data-testid="replay-gone"] a')!;
    expect(back.getAttribute("href")).toBe("/");
    expect(back.textContent).toBe("Back to home");
    expect(document.body.textContent).not.toContain("your matches");
  });
});
