// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicControl, MusicPopover } from "@/components/audio/MusicControl";
import { MusicProvider } from "@/components/audio/MusicProvider";
import { MUSIC_ENABLED, writeMusicEnabled } from "@/components/audio/music-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement;
let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

beforeEach(() => {
  window.localStorage.clear();
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: play,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    value: pause,
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

describe("background music (#848 temporarily disabled)", () => {
  it("ships with the music flag off", () => {
    expect(MUSIC_ENABLED).toBe(false);
  });

  it("never renders audio or plays after user interactions", () => {
    render(
      <MusicProvider>
        <MusicControl />
        <p>content</p>
      </MusicProvider>,
    );
    expect(host.querySelector('[data-testid="music-audio"]')).toBeNull();
    expect(host.textContent).toBe("content");
    for (const event of ["pointerdown", "mousedown", "touchstart", "keydown"]) {
      act(() => {
        window.dispatchEvent(new Event(event));
      });
    }
    expect(host.querySelector("audio")).toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalledTimes(0);
  });

  it("stays silent even when the stored preference is on", () => {
    writeMusicEnabled(true);
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(host.querySelector("audio")).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });

  it("hides the control in every variant", () => {
    for (const variant of ["menu", "panel", "drawer"] as const) {
      render(<MusicControl variant={variant} />);
      expect(host.querySelector('[data-testid="music-control"]')).toBeNull();
      expect(host.querySelector('[data-testid="music-toggle"]')).toBeNull();
      expect(host.querySelector('[data-testid="music-volume"]')).toBeNull();
      act(() => root?.unmount());
      host.remove();
      root = null;
    }
  });

  it("hides the topbar music popover and its toggle", () => {
    render(<MusicPopover />);
    expect(host.querySelector('[data-testid="music-menu-toggle"]')).toBeNull();
    expect(host.querySelector('[data-testid="music-menu"]')).toBeNull();
  });
});
