import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DB_READ_TIMEOUT_MS,
  DatabaseTimeoutError,
  isTransientDatabaseError,
  readSequential,
  readWithDeadline,
  withTimeout,
} from "@/lib/db/read";

class FakeDbError extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.name = "FakeDbError";
    this.code = code;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("withTimeout", () => {
  it("returns the task result and clears the timer", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100, "Read")).resolves.toBe("ok");
  });

  it("rejects with DatabaseTimeoutError when the task never settles", async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise<string>(() => {}), 50, "Catalog");
    const expectation = expect(pending).rejects.toBeInstanceOf(DatabaseTimeoutError);
    await vi.advanceTimersByTimeAsync(50);
    await expectation;
  });
});

describe("isTransientDatabaseError", () => {
  it("recognizes stale-connection, timeout and connection SQLSTATE errors", () => {
    for (const code of [
      "QUERY_TIMEOUT",
      "CONNECTION_CLOSED",
      "CONNECTION_DESTROYED",
      "QUEUE_TIMEOUT",
      "ECONNRESET",
      "ETIMEDOUT",
      "57P01",
      "53300",
      "08006",
    ]) {
      expect(isTransientDatabaseError(new FakeDbError(code))).toBe(true);
    }
  });

  it("reads wrapped DrizzleQueryError causes", () => {
    const wrapped = new Error("Failed query: select 1");
    (wrapped as Error & { cause?: unknown }).cause = new FakeDbError("QUERY_TIMEOUT");
    expect(isTransientDatabaseError(wrapped)).toBe(true);
  });

  it("does not treat config or generic application errors as transient", () => {
    expect(isTransientDatabaseError(new Error("DATABASE_URL is not set"))).toBe(false);
    expect(isTransientDatabaseError(new FakeDbError("42P01"))).toBe(false);
    expect(isTransientDatabaseError("network")).toBe(false);
  });
});

describe("readWithDeadline", () => {
  it("retries a transient driver error once after a short delay and returns the retry result", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new FakeDbError("CONNECTION_CLOSED"))
      .mockResolvedValueOnce("fresh");
    await expect(readWithDeadline(run, { retryDelayMs: 1, timeoutMs: 500 })).resolves.toBe("fresh");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient errors", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new Error("DATABASE_URL is not set"));
    await expect(readWithDeadline(run, { timeoutMs: 500 })).rejects.toThrow("DATABASE_URL");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("fails a hung read at the deadline instead of waiting forever", async () => {
    vi.useFakeTimers();
    const run = vi.fn<() => Promise<string>>(() => new Promise<string>(() => {}));
    const pending = readWithDeadline(run, { timeoutMs: DB_READ_TIMEOUT_MS, label: "Deck catalog" });
    const expectation = expect(pending).rejects.toBeInstanceOf(DatabaseTimeoutError);
    await vi.advanceTimersByTimeAsync(DB_READ_TIMEOUT_MS);
    await expectation;
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("caps a retry sequence at the total deadline", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const run = vi.fn<() => Promise<string>>(() => {
      calls += 1;
      if (calls === 1) return Promise.reject(new FakeDbError("ECONNRESET"));
      return new Promise<string>(() => {});
    });
    const pending = readWithDeadline(run, { timeoutMs: 300, retryDelayMs: 5 });
    const expectation = expect(pending).rejects.toBeInstanceOf(DatabaseTimeoutError);
    await vi.advanceTimersByTimeAsync(300);
    await expectation;
    expect(calls).toBe(2);
  });
});

describe("readSequential", () => {
  it("runs reads one at a time in order and returns the tuple result", async () => {
    let active = 0;
    let maxActive = 0;
    const release: Array<() => void> = [];
    const task =
      <T>(value: T) =>
      () =>
        new Promise<T>((resolve) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          release.push(() => {
            active -= 1;
            resolve(value);
          });
        });

    const pending = readSequential([task("first"), task(2), task(true)] as const);
    expect(release).toHaveLength(1);
    release[0]!();
    await Promise.resolve();
    await Promise.resolve();
    expect(release).toHaveLength(2);
    release[1]!();
    await Promise.resolve();
    await Promise.resolve();
    expect(release).toHaveLength(3);
    release[2]!();
    await expect(pending).resolves.toEqual(["first", 2, true]);
    expect(maxActive).toBe(1);
  });

  it("does not start later reads after one rejects", async () => {
    const later = vi.fn<() => Promise<string>>().mockResolvedValue("late");
    await expect(
      readSequential([
        () => Promise.resolve("ok"),
        () => Promise.reject(new FakeDbError("CONNECTION_CLOSED")),
        later,
      ]),
    ).rejects.toThrow("CONNECTION_CLOSED");
    expect(later).not.toHaveBeenCalled();
  });

  it("resolves an empty list without touching any reader", async () => {
    await expect(readSequential([])).resolves.toEqual([]);
  });
});
