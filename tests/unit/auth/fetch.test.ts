import { describe, expect, it, vi } from "vitest";
import { AUTH_FETCH_TIMEOUT_MS, fetchWithTimeout } from "@/lib/auth/fetch";

describe("fetchWithTimeout", () => {
  it("aborts a hanging Supabase Auth request at the timeout", async () => {
    const hangingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
            once: true,
          });
        }),
    ) as unknown as typeof fetch;
    const wrapped = fetchWithTimeout(10, hangingFetch);
    const started = Date.now();
    await expect(wrapped("https://auth.local/auth/v1/user")).rejects.toBeDefined();
    expect(Date.now() - started).toBeLessThan(AUTH_FETCH_TIMEOUT_MS);
    expect(hangingFetch).toHaveBeenCalledTimes(1);
  });

  it("passes through normal responses and forwards caller aborts", async () => {
    const baseFetch = vi.fn(
      async () => new Response("ok", { status: 200 }),
    ) as unknown as typeof fetch;
    const wrapped = fetchWithTimeout(1000, baseFetch);
    const response = await wrapped("https://auth.local/auth/v1/settings", { method: "GET" });
    expect(response.status).toBe(200);
    expect(baseFetch).toHaveBeenCalledWith(
      "https://auth.local/auth/v1/settings",
      expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) }),
    );

    const caller = new AbortController();
    caller.abort();
    const abortedFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          if (init?.signal?.aborted) reject(new Error("caller aborted"));
        }),
    ) as unknown as typeof fetch;
    await expect(
      fetchWithTimeout(1000, abortedFetch)("https://auth.local", { signal: caller.signal }),
    ).rejects.toThrow("caller aborted");
  });
});
