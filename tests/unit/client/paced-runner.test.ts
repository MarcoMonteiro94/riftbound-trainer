import { describe, expect, it, vi } from "vitest";
import type { BotInput } from "@/lib/sim/ai";
import type { IntentInput } from "@/lib/sim/engine";
import { BotCancelledError, createPacedRunner } from "@/lib/sim/client";

const INPUT = {} as BotInput;
const INTENT: IntentInput = { type: "endTurn", seat: "p2" };

function fakeInner() {
  return { choose: vi.fn(async () => INTENT), cancel: vi.fn(), dispose: vi.fn() };
}

describe("createPacedRunner", () => {
  it("holds the move until the delay has passed since the request", async () => {
    vi.useFakeTimers();
    try {
      const runner = createPacedRunner(fakeInner(), { delayMs: 500 });
      let done = false;
      void runner.choose(INPUT).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait with skip on", async () => {
    const runner = createPacedRunner(fakeInner(), { delayMs: 60_000, skip: () => true });
    await expect(runner.choose(INPUT)).resolves.toEqual(INTENT);
  });

  it("flush releases a waiting move at once", async () => {
    const runner = createPacedRunner(fakeInner(), { delayMs: 60_000 });
    const move = runner.choose(INPUT);
    await Promise.resolve();
    await Promise.resolve();
    runner.flush();
    await expect(move).resolves.toEqual(INTENT);
  });

  it("cancel rejects a waiting move and cancels the inner runner", async () => {
    const inner = fakeInner();
    const runner = createPacedRunner(inner, { delayMs: 60_000 });
    const move = runner.choose(INPUT);
    const assertion = expect(move).rejects.toBeInstanceOf(BotCancelledError);
    await Promise.resolve();
    await Promise.resolve();
    runner.cancel();
    await assertion;
    expect(inner.cancel).toHaveBeenCalled();
  });

  it("dispose releases the inner runner", () => {
    const inner = fakeInner();
    createPacedRunner(inner).dispose();
    expect(inner.dispose).toHaveBeenCalled();
  });
});
