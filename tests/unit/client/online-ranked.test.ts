import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import {
  fetchOwnRankedProfile,
  type FetchOwnRankedProfileOptions,
} from "@/lib/sim/client/online/ranked-client";
import { queueCancelMessage, queueJoinMessage } from "@/lib/sim/client/online/extensions/queue";

const PROFILE = {
  season: "2026-12",
  rating: 1216,
  peakRating: 1216,
  games: 1,
  wins: 1,
  losses: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchSpy(response: Response | Error) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    if (response instanceof Error) throw response;
    return response;
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const baseOptions: FetchOwnRankedProfileOptions = {
  baseUrl: "http://localhost:3001/",
  authToken: "access-token-value",
};

describe("queueJoinMessage (#1008)", () => {
  it("keeps the casual default byte-compatible and omits empty auth tokens", () => {
    expect(queueJoinMessage()).toEqual({ type: "queue", v: PROTOCOL_VERSION, action: "join" });
    expect(
      queueJoinMessage({ mode: "casual", name: "Ada", deck: { kind: "starter", id: "annie" } }),
    ).toEqual({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      name: "Ada",
      deck: { kind: "starter", id: "annie" },
    });
    expect(queueJoinMessage({ authToken: "   " })).not.toHaveProperty("authToken");
  });

  it("builds the queue cancel message for leaving the queue", () => {
    expect(queueCancelMessage()).toEqual({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "cancel",
    });
  });

  it("sends mode ranked and the trimmed access token for ranked", () => {
    expect(
      queueJoinMessage({
        mode: "ranked",
        name: "Ada",
        deck: { kind: "starter", id: "garen" },
        authToken: "  token-1  ",
      }),
    ).toEqual({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      mode: "ranked",
      name: "Ada",
      deck: { kind: "starter", id: "garen" },
      authToken: "token-1",
    });
  });
});

describe("fetchOwnRankedProfile (#1008)", () => {
  it("reads GET /ranked/me with a Bearer header, never in the URL, and validates the profile", async () => {
    const { calls, fetchImpl } = fetchSpy(jsonResponse(PROFILE));
    const result = await fetchOwnRankedProfile({ ...baseOptions, fetchImpl });
    expect(result).toEqual({ ok: true, profile: PROFILE });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://localhost:3001/ranked/me");
    expect(calls[0]!.url).not.toContain(baseOptions.authToken);
    expect(calls[0]!.init?.method).toBe("GET");
    expect(calls[0]!.init?.headers).toMatchObject({
      Authorization: "Bearer access-token-value",
      Accept: "application/json",
    });
  });

  it("passes an explicit season query parameter", async () => {
    const { calls, fetchImpl } = fetchSpy(jsonResponse({ ...PROFILE, season: "2026-11" }));
    const result = await fetchOwnRankedProfile({ ...baseOptions, season: "2026-11", fetchImpl });
    expect(result.ok).toBe(true);
    expect(calls[0]!.url).toBe("http://localhost:3001/ranked/me?season=2026-11");
  });

  it("maps 401/503 and server errors to clear client codes and messages", async () => {
    const unauthorized = fetchSpy(
      jsonResponse({ error: "unauthorized", message: "Sign in to view your Ranked rating" }, 401),
    );
    expect(
      await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: unauthorized.fetchImpl }),
    ).toEqual({
      ok: false,
      code: "unauthorized",
      message: "Sign in to view your Ranked rating",
    });

    const notConfigured = fetchSpy(
      jsonResponse({ error: "not_configured", message: "Not configured" }, 401),
    );
    expect(
      await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: notConfigured.fetchImpl }),
    ).toEqual({ ok: false, code: "not_configured", message: "Not configured" });

    const badSeason = fetchSpy(
      jsonResponse({ error: "invalid_request", message: "Season must be YYYY-MM" }, 400),
    );
    expect(await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: badSeason.fetchImpl })).toEqual(
      { ok: false, code: "invalid_request", message: "Season must be YYYY-MM" },
    );

    const broken = fetchSpy(jsonResponse({ message: "Ranked rating is unavailable" }, 500));
    expect(await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: broken.fetchImpl })).toEqual({
      ok: false,
      code: "server_error",
      message: "Ranked rating is unavailable",
    });
  });

  it("rejects invalid JSON or a profile outside the protocol schema", async () => {
    const notJson = fetchSpy(new Response("not json", { status: 200 }));
    expect(await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: notJson.fetchImpl })).toEqual({
      ok: false,
      code: "invalid_response",
      message: "The server returned an invalid Ranked profile.",
    });

    const invalidShape = fetchSpy(jsonResponse({ ...PROFILE, season: "2026-13" }));
    expect(
      await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: invalidShape.fetchImpl }),
    ).toMatchObject({ ok: false, code: "invalid_response" });
  });

  it("returns network errors, aborts and local validation without calling fetch", async () => {
    const network = fetchSpy(new Error("offline"));
    expect(await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: network.fetchImpl })).toEqual({
      ok: false,
      code: "network",
      message: "Could not reach the game server",
    });

    const aborted = fetchSpy(new DOMException("aborted", "AbortError"));
    expect(await fetchOwnRankedProfile({ ...baseOptions, fetchImpl: aborted.fetchImpl })).toEqual({
      ok: false,
      code: "aborted",
      message: "Request cancelled.",
    });

    const unreachable = fetchSpy(jsonResponse(PROFILE));
    expect(
      await fetchOwnRankedProfile({
        ...baseOptions,
        authToken: "  ",
        fetchImpl: unreachable.fetchImpl,
      }),
    ).toEqual({ ok: false, code: "unauthorized", message: "Sign in to view your Ranked rating" });
    expect(unreachable.calls).toHaveLength(0);

    expect(
      await fetchOwnRankedProfile({
        ...baseOptions,
        baseUrl: "  ",
        fetchImpl: unreachable.fetchImpl,
      }),
    ).toMatchObject({ ok: false, code: "invalid_request" });
    expect(unreachable.calls).toHaveLength(0);
  });
});
