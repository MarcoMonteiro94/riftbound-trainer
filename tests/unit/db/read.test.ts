import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DB_READ_TIMEOUT_MS,
  DatabaseTimeoutError,
  isTransientDatabaseError,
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
  it("recognizes pg driver timeout, connection and SQLSTATE errors", () => {
    for (const code of [
      "ECONNRESET",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "57P01",
      "57P02",
      "57P03",
      "57014",
      "53300",
      "08006",
    ]) {
      expect(isTransientDatabaseError(new FakeDbError(code))).toBe(true);
    }
    expect(isTransientDatabaseError(new Error("Query read timeout"))).toBe(true);
    expect(isTransientDatabaseError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isTransientDatabaseError(new Error("timeout exceeded when trying to connect"))).toBe(
      true,
    );
  });

  it("reads wrapped DrizzleQueryError causes and messages", () => {
    const wrapped = new Error("Failed query: select 1");
    (wrapped as Error & { cause?: unknown }).cause = new FakeDbError("57P01");
    expect(isTransientDatabaseError(wrapped)).toBe(true);
    const wrappedTimeout = new Error("Failed query: select 1");
    (wrappedTimeout as Error & { cause?: unknown }).cause = new Error("Query read timeout");
    expect(isTransientDatabaseError(wrappedTimeout)).toBe(true);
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
      .mockRejectedValueOnce(new FakeDbError("ECONNRESET"))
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
