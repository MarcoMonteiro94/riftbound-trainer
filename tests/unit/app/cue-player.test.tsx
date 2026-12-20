// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "@/lib/sim/engine";
import type { LogEntry } from "@/lib/sim/client/match-controller";
import { createCueAudioSink } from "@/components/audio/cue-synth";
import { useFocusCueEngine, type FocusCueEngineInput } from "@/components/audio/CueProvider";
import { writeCueEnabled, writeCueHaptics } from "@/components/audio/cue-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let events: string[];
let onCue: (event: Event) => void;

function view(turnPlayer: "p1" | "p2", seq = 1): GameState {
  return {
    status: { kind: "playing" },
    seq,
    turn: { number: 1, turnPlayer, phase: "main" },
    chain: { items: [], priority: null, passes: [] },
    showdown: null,
    pendingDecision: null,
    players: { p1: { points: 0 }, p2: { points: 0 } },
    victoryScore: 8,
  } as unknown as GameState;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.localStorage.clear();
  events = [];
  onCue = (event: Event) => {
    events.push((event as CustomEvent<{ cue: string }>).detail.cue);
  };
  window.addEventListener("riftbound:cue", onCue);
});

afterEach(() => {
  window.removeEventListener("riftbound:cue", onCue);
  act(() => root.unmount());
  container.remove();
});

function Harness({ input }: { readonly input: FocusCueEngineInput }) {
  const { controller, lastCueId } = useFocusCueEngine(input);
  return (
    <div
      data-testid="harness"
      data-last-cue={lastCueId ?? ""}
      data-status={controller.audioStatus}
      data-last-time={controller.lastCue ? controller.lastCue.at : ""}
    >
      <button
        type="button"
        data-testid="test-cue"
        onClick={() => controller.testCue("your-priority")}
      >
        Test
      </button>
    </div>
  );
}

const harness = () => container.querySelector<HTMLElement>('[data-testid="harness"]')!;

describe("createCueAudioSink", () => {
  it("creates no AudioContext before unlock, never queues pre-unlock cues, and scales volume by 0.55", () => {
    const context = { state: "running", currentTime: 0 } as unknown as AudioContext;
    const createContext = vi.fn(() => context);
    const synth = vi.fn();
    const sink = createCueAudioSink({ createContext, synth });

    sink.play("your-turn", 0.4);
    expect(createContext).not.toHaveBeenCalled();
    expect(synth).not.toHaveBeenCalled();

    sink.unlock();
    sink.unlock();
    expect(createContext).toHaveBeenCalledTimes(1);

    sink.play("your-turn", 0.4);
    expect(synth).toHaveBeenCalledTimes(1);
    expect(synth.mock.calls[0]![0]).toBe(context);
    expect(synth.mock.calls[0]![1]).toBe("your-turn");
    expect(synth.mock.calls[0]![2]).toBeCloseTo(0.4 * 0.55, 5);

    sink.play("your-turn", 0);
    expect(synth).toHaveBeenCalledTimes(1);
    sink.dispose();
  });
});

describe("useFocusCueEngine", () => {
  it("stays silent on mount, does not play before the first gesture, and never queues that cue", async () => {
    const base = { seat: "p1" as const, log: [] as LogEntry[] };
    act(() => root.render(<Harness input={{ ...base, view: view("p2") }} />));
    expect(harness().dataset.lastCue).toBe("");
    act(() => root.render(<Harness input={{ ...base, view: view("p1", 2) }} />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 170));
    });
    expect(events).toEqual(["your-turn"]);
    expect(harness().dataset.lastCue).toBe("your-turn");
    expect(harness().dataset.status).toBe("locked");
  });

  it("unlocks audio on the first gesture and then plays cues", async () => {
    class FakeAudioContext {
      state = "running";
      currentTime = 0;
      sampleRate = 44_100;
      destination = {};
      starts = 0;
      resume = vi.fn(() => Promise.resolve());
      close = vi.fn(() => Promise.resolve());
      createGain() {
        return {
          gain: {
            setValueAtTime: () => undefined,
            exponentialRampToValueAtTime: () => undefined,
          },
          connect: () => undefined,
        };
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime: () => undefined },
          connect: () => undefined,
          start: () => {
            this.starts += 1;
          },
          stop: () => undefined,
        };
      }
      createBuffer(_channels: number, length: number) {
        return { getChannelData: () => new Float32Array(length) };
      }
      createBufferSource() {
        return {
          buffer: null,
          connect: () => undefined,
          start: () => undefined,
          stop: () => undefined,
        };
      }
      createBiquadFilter() {
        return {
          type: "bandpass",
          frequency: { setValueAtTime: () => undefined },
          Q: { setValueAtTime: () => undefined },
          connect: () => undefined,
        };
      }
    }
    let constructed = 0;
    const original = window.AudioContext;
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class extends FakeAudioContext {
        constructor() {
          super();
          constructed += 1;
        }
      },
    });
    try {
      const base = { seat: "p1" as const, log: [] as LogEntry[] };
      act(() => root.render(<Harness input={{ ...base, view: view("p2") }} />));
      act(() => root.render(<Harness input={{ ...base, view: view("p1", 2) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      expect(constructed).toBe(0);
      expect(harness().dataset.status).toBe("locked");
      expect(events).toEqual(["your-turn"]);

      act(() => {
        window.dispatchEvent(new Event("pointerdown"));
      });
      expect(constructed).toBe(1);
      expect(harness().dataset.status).toBe("ready");

      act(() => root.render(<Harness input={{ ...base, view: view("p2", 3) }} />));
      act(() => root.render(<Harness input={{ ...base, view: view("p1", 4) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      expect(events.at(-1)).toBe("your-turn");
    } finally {
      Object.defineProperty(window, "AudioContext", { configurable: true, value: original });
    }
  });

  it("creates no AudioContext and announces no cue when sound is muted", async () => {
    writeCueEnabled(false);
    let constructed = 0;
    const original = window.AudioContext;
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class {
        constructor() {
          constructed += 1;
        }
      },
    });
    try {
      const base = { seat: "p1" as const, log: [] as LogEntry[] };
      act(() => root.render(<Harness input={{ ...base, view: view("p2") }} />));
      act(() => {
        window.dispatchEvent(new Event("pointerdown"));
      });
      act(() => root.render(<Harness input={{ ...base, view: view("p1", 2) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      expect(constructed).toBe(0);
      expect(events).toEqual([]);
      expect(harness().dataset.lastCue).toBe("");
      expect(harness().dataset.status).toBe("off");
    } finally {
      Object.defineProperty(window, "AudioContext", { configurable: true, value: original });
    }
  });

  it("Test reproduces the chosen cue without changing game state and updates Last cue", () => {
    const base = { seat: "p1" as const, log: [] as LogEntry[] };
    const state = view("p1");
    act(() => root.render(<Harness input={{ ...base, view: state }} />));
    const button = container.querySelector<HTMLButtonElement>('[data-testid="test-cue"]')!;
    act(() => button.click());
    expect(events).toEqual(["your-priority"]);
    expect(harness().dataset.lastCue).toBe("your-priority");
    expect(harness().dataset.lastTime).not.toBe("");
  });

  it("vibrates only with opt-in haptics and when navigator.vibrate exists", async () => {
    const original = navigator.vibrate;
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
    try {
      const base = { seat: "p1" as const, log: [] as LogEntry[] };
      act(() => root.render(<Harness input={{ ...base, view: view("p2") }} />));
      act(() => root.render(<Harness input={{ ...base, view: view("p1", 2) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      expect(vibrate).not.toHaveBeenCalled();

      act(() => writeCueHaptics(true));
      act(() => root.render(<Harness input={{ ...base, view: view("p2", 3) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      act(() => root.render(<Harness input={{ ...base, view: view("p1", 4) }} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 170));
      });
      expect(vibrate).toHaveBeenCalledWith([24, 70, 24]);
    } finally {
      Object.defineProperty(navigator, "vibrate", { configurable: true, value: original });
    }
  });
});
