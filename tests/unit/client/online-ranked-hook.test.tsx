// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRankedProfile, type RankedProfileState } from "@/lib/sim/client/react/online-ranked";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = {
  season: "2026-12",
  rating: 1216,
  peakRating: 1216,
  games: 1,
  wins: 1,
  losses: 0,
};

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const containers: HTMLElement[] = [];
const roots: Array<ReturnType<typeof createRoot>> = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount());
  }
  for (const container of containers.splice(0)) container.remove();
});

function renderHook(options: Parameters<typeof useRankedProfile>[0]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  containers.push(container);
  const root = createRoot(container);
  roots.push(root);
  let latest: RankedProfileState | null = null;
  function Probe() {
    latest = useRankedProfile(options);
    return null;
  }
  act(() => root.render(<Probe />));
  return {
    current: () => latest!,
    rerender: (next: Parameters<typeof useRankedProfile>[0]) => {
      options = next;
      act(() => root.render(<Probe />));
    },
  };
}

describe("useRankedProfile (#1008)", () => {
  it("stays guest for a missing/empty token and never fetches", () => {
    const fetchImpl = vi.fn();
    const hook = renderHook({
      baseUrl: "http://localhost:3001",
      authToken: "",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(hook.current().status).toBe("guest");
    expect(hook.current().profile).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("loads the own profile with a token, exposes loading then ready, and refreshes", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    const responses = [first, second];
    const calls: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      const next = responses.shift();
      if (next === undefined) throw new Error("unexpected fetch");
      return next.promise;
    });
    const hook = renderHook({
      baseUrl: "http://localhost:3001",
      authToken: "token-1",
      season: "2026-12",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(hook.current().status).toBe("loading");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://localhost:3001/ranked/me?season=2026-12");
    expect(calls[0]!.init?.headers).toMatchObject({ Authorization: "Bearer token-1" });

    await act(async () => {
      first.resolve(
        new Response(JSON.stringify(PROFILE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    expect(hook.current()).toMatchObject({ status: "ready", profile: PROFILE, error: null });

    act(() => hook.current().refresh());
    expect(hook.current().status).toBe("loading");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await act(async () => {
      second.resolve(
        new Response(JSON.stringify({ ...PROFILE, rating: 1232, games: 2, wins: 2 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    expect(hook.current()).toMatchObject({
      status: "ready",
      profile: { rating: 1232, games: 2 },
    });
  });

  it("surfaces a server rejection as error state with its code and message", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "Invalid account token" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );
    const hook = renderHook({
      baseUrl: "http://localhost:3001",
      authToken: "bad-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(hook.current()).toMatchObject({
      status: "error",
      profile: null,
      code: "unauthorized",
      error: "Invalid account token",
    });
  });
});
