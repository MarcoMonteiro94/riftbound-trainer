// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyInviteButton } from "@/app/online/copy-invite-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe("CopyInviteButton invite link states (#1032)", () => {
  const url = "https://trainer.test/online/room/ROOM2345";

  it("announces the copied state with a stable label", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    act(() => root.render(<CopyInviteButton url={url} />));
    expect(query("online-invite-url")).toBeNull();

    const button = query("online-copy-invite") as HTMLButtonElement;
    expect(button.textContent).toBe("Copy invite link");
    await act(async () => button.click());
    expect(writeText).toHaveBeenCalledWith(url);
    expect(button.textContent).toBe("Link copied");
    const live = container.querySelector('[role="status"][aria-live="polite"]');
    expect(live?.textContent).toContain("Invite link copied.");
  });

  it("keeps the link visible and explains the failure when the clipboard is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    act(() => root.render(<CopyInviteButton url={url} />));
    const button = query("online-copy-invite") as HTMLButtonElement;
    await act(async () => button.click());
    expect(button.textContent).toBe("Copy invite link");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t copy the link",
    );
    expect(query("online-invite-url")?.textContent).toBe(url);
  });
});
