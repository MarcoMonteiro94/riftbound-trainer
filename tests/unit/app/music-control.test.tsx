// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicControl } from "@/components/audio/MusicControl";
import { MusicProvider } from "@/components/audio/MusicProvider";
import {
  MUSIC_STORAGE_ENABLED,
  MUSIC_STORAGE_VOLUME,
  MUSIC_TRACK_URL,
  writeMusicEnabled,
} from "@/components/audio/music-store";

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
  host.remove();
  root = null;
});

function audio(): HTMLAudioElement {
  return host.querySelector('[data-testid="music-audio"]') as HTMLAudioElement;
}

function toggle(): HTMLButtonElement {
  return host.querySelector('[data-testid="music-toggle"]') as HTMLButtonElement;
}

describe("background music", () => {
  it("does not load or play before the first user interaction", () => {
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    expect(audio().hasAttribute("src")).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("starts the loop on the first interaction at the low default volume", () => {
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(audio().getAttribute("src")).toBe(MUSIC_TRACK_URL);
    expect(audio().volume).toBeCloseTo(0.25, 2);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("toggles music off/on, persists and pauses the audio", () => {
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(window.localStorage.getItem(MUSIC_STORAGE_ENABLED)).toBe("false");
    expect(pause).toHaveBeenCalled();
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("does not start after interaction when the saved preference is off", () => {
    writeMusicEnabled(false);
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(audio().hasAttribute("src")).toBe(false);
    expect(play).not.toHaveBeenCalled();
  });

  it("changes and persists the volume", () => {
    render(
      <MusicProvider>
        <MusicControl />
      </MusicProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    const range = host.querySelector('[data-testid="music-volume"]') as HTMLInputElement;
    expect(range.value).toBe("25");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(range, "60");
      range.dispatchEvent(new Event("input", { bubbles: true }));
      range.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(window.localStorage.getItem(MUSIC_STORAGE_VOLUME)).toBe("0.6");
    expect(audio().volume).toBeCloseTo(0.6, 2);
  });
});
