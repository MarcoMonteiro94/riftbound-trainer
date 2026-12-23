import { describe, expect, it } from "vitest";
import { AUTO_RESOLVE_DELAY_MS, createAutoResolvePacer } from "@/lib/sim/client";

type Timer = { readonly fn: () => void; readonly ms: number };

function fakeTimers() {
  let nextId = 1;
  const timers = new Map<number, Timer>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (handle: unknown) => {
      timers.delete(handle as number);
    },
    pending: () => [...timers.values()],
    fireNext: () => {
      const [id, timer] = [...timers][0] ?? [];
      if (id === undefined || timer === undefined) return;
      timers.delete(id);
      timer.fn();
    },
  };
}

describe("createAutoResolvePacer (#1285)", () => {
  it("holds a pass for the readable delay and runs it when the timer fires", () => {
    const timers = fakeTimers();
    const pacer = createAutoResolvePacer({
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    let runs = 0;
    pacer.schedule(() => {
      runs += 1;
    });
    expect(timers.pending().map((timer) => timer.ms)).toEqual([AUTO_RESOLVE_DELAY_MS]);
    expect(runs).toBe(0);
    timers.fireNext();
    expect(runs).toBe(1);
    expect(timers.pending()).toHaveLength(0);
  });

  it("cancels a scheduled pass", () => {
    const timers = fakeTimers();
    const pacer = createAutoResolvePacer({
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    let runs = 0;
    const cancel = pacer.schedule(() => {
      runs += 1;
    });
    cancel();
    expect(timers.pending()).toHaveLength(0);
    expect(runs).toBe(0);
  });

  it("flush releases pending passes at once; dispose cancels them", () => {
    const timers = fakeTimers();
    const pacer = createAutoResolvePacer({
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    let runs = 0;
    pacer.schedule(() => {
      runs += 1;
    });
    pacer.schedule(() => {
      runs += 2;
    });
    pacer.flush();
    expect(runs).toBe(3);
    expect(timers.pending()).toHaveLength(0);

    pacer.schedule(() => {
      runs += 10;
    });
    pacer.dispose();
    expect(timers.pending()).toHaveLength(0);
    expect(runs).toBe(3);
  });

  it("schedules at 0ms when Skip animation is on", () => {
    const timers = fakeTimers();
    let skip = false;
    const pacer = createAutoResolvePacer({
      skip: () => skip,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    pacer.schedule(() => undefined);
    expect(timers.pending()[0]?.ms).toBe(AUTO_RESOLVE_DELAY_MS);
    timers.fireNext();
    skip = true;
    pacer.schedule(() => undefined);
    expect(timers.pending()[0]?.ms).toBe(0);
  });

  it("a Hold window keeps its own time: Skip animation and flush do not cut it (#1296)", () => {
    const timers = fakeTimers();
    const pacer = createAutoResolvePacer({
      skip: () => true,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    let runs = 0;
    pacer.schedule(() => {
      runs += 1;
    }, 2000);
    expect(timers.pending().map((timer) => timer.ms)).toEqual([2000]);
    pacer.flush();
    expect(runs).toBe(0);
    pacer.dispose();
    expect(timers.pending()).toHaveLength(0);
  });
});
