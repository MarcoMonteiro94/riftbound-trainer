// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflinePack } from "@/components/offline/OfflinePack";
import { OfflineProvider } from "@/components/offline/OfflineProvider";
import { OfflineStatusBanner } from "@/components/offline/OfflineStatus";
import { PwaInstall } from "@/components/offline/PwaInstall";
import { playStarterDecks } from "@/app/play/play-decks";
import { PlayScreen } from "@/app/play/play-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/online",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root | null = null;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  setOnline(true);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

describe("offline UI states (#997)", () => {
  it("shows the offline status banner only while offline with a live role", () => {
    render(
      <OfflineProvider>
        <OfflineStatusBanner />
      </OfflineProvider>,
    );
    expect(host.querySelector('[data-testid="offline-banner"]')).toBeNull();
    setOnline(false);
    const banner = host.querySelector('[data-testid="offline-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("role")).toBe("status");
    expect(banner?.textContent).toContain("Offline");
    setOnline(true);
    expect(host.querySelector('[data-testid="offline-banner"]')).toBeNull();
  });

  it("blocks the friend room actions while offline", () => {
    render(
      <OfflineProvider>
        <PlayScreen decks={playStarterDecks()} route="online" initialMode="friend" />
      </OfflineProvider>,
    );
    const byTestId = (id: string) =>
      document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
    expect(byTestId("play-go").disabled).toBe(false);
    setOnline(false);
    expect(byTestId("play-go").disabled).toBe(true);
    expect(byTestId("room-join").disabled).toBe(true);
    expect(byTestId("room-watch").disabled).toBe(true);
    expect(document.body.textContent).toContain("Needs a connection");
  });

  it("offers the native install prompt and reports when the app is installed", async () => {
    render(<PwaInstall />);
    expect(host.querySelector('[data-testid="pwa-install-button"]')).toBeNull();
    const prompt = vi.fn(async () => {});
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    const button = host.querySelector('[data-testid="pwa-install-button"]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(button.textContent).toBe("Install app");
    await act(async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(prompt).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-testid="pwa-installed-state"]')?.textContent).toBe(
      "Installed as an app.",
    );
  });

  it("disables the offline pack download while offline and explains why", async () => {
    setOnline(false);
    render(
      <OfflineProvider>
        <OfflinePack p1="annie" p2="garen" p1Label="Annie" p2Label="Garen" />
      </OfflineProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const button = host.querySelector('[data-testid="offline-pack-download"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(host.querySelector('[data-testid="offline-pack"]')?.getAttribute("data-online")).toBe(
      "false",
    );
    expect(host.querySelector('[data-testid="offline-pack"]')?.textContent).toContain(
      "Offline pack",
    );
  });
});
