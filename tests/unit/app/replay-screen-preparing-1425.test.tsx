// @vitest-environment jsdom
/**
 * #1425: o replay online pode chegar depois do resultado (o servidor refaz a
 * partida antes de gravar). A tela espera em "Preparing the replay…" pelo
 * match recente sem replay, usando o cabeçalho Date da resposta, e desiste em
 * 30 s ou quando a tela é fechada.
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchReplaySchema } from "@/lib/sim/replay/format";

vi.mock("@/app/replay/replay-player", () => ({
  ReplayPlayer: () => "REPLAY_PLAYER",
}));
vi.mock("@/lib/sim/replay/definitions", () => ({ replayDefinitions: () => ({}) }));
vi.mock("@/lib/sim/replay/timeline", () => ({
  loadReplayTimelineInParts: async () => ({
    status: "ok",
    lastReliableStep: 0,
    steps: [],
    marks: [],
  }),
}));
vi.mock("@/lib/sim/replay/player-model", () => ({ buildReplayModel: () => ({ plays: [] }) }));
vi.mock("@/lib/sim/client/seat-names", () => ({
  resolveSeatNames: () => ({ p1: "You", p2: "Bot" }),
}));

const { ReplayScreen } = await import("@/app/replay/replay-screen");

const MATCH_ID = "10000000-0000-4000-8000-000000000001";
const REPLAY_URL = `/api/me/matches/${MATCH_ID}/replay`;
const DETAIL_URL = `/api/me/matches/${MATCH_ID}`;
const SERVER_DATE = "Wed, 23 Dec 2026 12:00:00 GMT";
const RECORDED = matchReplaySchema.parse(
  JSON.parse(readFileSync("tests/fixtures/replays/before-1407.json", "utf8")),
);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function reply(status: number, body: unknown, date = SERVER_DATE): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ Date: date }),
    json: async () => body,
  } as unknown as Response;
}

function jsonReplay(): Response {
  return reply(200, { viewerSeat: "p1", spectator: false, replay: RECORDED });
}

const flush = async () => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
};

async function renderScreen(): Promise<void> {
  await act(async () => {
    root.render(<ReplayScreen source={{ kind: "online", matchId: MATCH_ID }} backHref="/you" />);
    await flush();
  });
}

const playerShown = () => container.textContent?.includes("REPLAY_PLAYER") === true;
const loadingShown = () => container.querySelector('[data-testid="replay-loading"]') !== null;
const goneShown = () => container.querySelector('[data-testid="replay-gone"]') !== null;

describe("online replay screen preparing wait (#1425)", () => {
  it("polls 404 replays while the match is fresh and opens on 200", async () => {
    vi.useFakeTimers();
    // Device clock far from the server Date: only the response header counts.
    vi.setSystemTime(new Date("2030-01-01T00:00:00.000Z"));
    let replays = 0;
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url === REPLAY_URL) {
          replays += 1;
          return replays <= 2 ? reply(404, { error: "not_found" }) : jsonReplay();
        }
        if (url === DETAIL_URL) {
          return reply(200, {
            hasReplay: false,
            finishedAt: "2026-12-23T11:59:30.000Z",
          });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );

    await renderScreen();
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL]);
    expect(loadingShown()).toBe(true);
    expect(container.textContent).toContain("Preparing the replay…");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
      await flush();
    });
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL, REPLAY_URL]);
    expect(loadingShown()).toBe(true);
    expect(playerShown()).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
      await flush();
    });
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL, REPLAY_URL, REPLAY_URL]);
    expect(playerShown()).toBe(true);
  });

  it("goes straight to gone for an old match, even with a very different device clock", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-01-01T00:00:00.000Z"));
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url === REPLAY_URL) return reply(404, { error: "not_found" });
        if (url === DETAIL_URL) {
          return reply(
            200,
            { hasReplay: false, finishedAt: "2026-12-23T11:57:59.000Z" },
            SERVER_DATE,
          );
        }
        throw new Error(`unexpected ${url}`);
      }),
    );

    await renderScreen();
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL]);
    expect(goneShown()).toBe(true);
    expect(loadingShown()).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
      await flush();
    });
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL]);
    expect(goneShown()).toBe(true);
  });

  it("retries immediately once when the detail already says hasReplay", async () => {
    vi.useFakeTimers();
    let replays = 0;
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url === REPLAY_URL) {
          replays += 1;
          return replays === 1 ? reply(404, { error: "not_found" }) : jsonReplay();
        }
        if (url === DETAIL_URL) {
          return reply(200, { hasReplay: true, finishedAt: "2026-12-23T11:59:59.000Z" });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );

    await renderScreen();
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL, REPLAY_URL]);
    expect(playerShown()).toBe(true);
  });

  it("gives up as gone after 30 seconds without a replay", async () => {
    vi.useFakeTimers();
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url === REPLAY_URL) return reply(404, { error: "not_found" });
        if (url === DETAIL_URL) {
          return reply(200, { hasReplay: false, finishedAt: "2026-12-23T11:59:30.000Z" });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );

    await renderScreen();
    expect(loadingShown()).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000);
      await flush();
    });
    expect(loadingShown()).toBe(true);
    expect(goneShown()).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      await flush();
    });
    expect(goneShown()).toBe(true);
    expect(loadingShown()).toBe(false);
    const calls = urls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      await flush();
    });
    expect(urls).toHaveLength(calls);
  });

  it("cancels the wait and makes no further requests after leaving the screen", async () => {
    vi.useFakeTimers();
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url === REPLAY_URL) return reply(404, { error: "not_found" });
        if (url === DETAIL_URL) {
          return reply(200, { hasReplay: false, finishedAt: "2026-12-23T11:59:30.000Z" });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );

    await renderScreen();
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL]);
    expect(loadingShown()).toBe(true);

    act(() => root.unmount());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      await flush();
    });
    expect(urls).toEqual([REPLAY_URL, DETAIL_URL]);
  });
});
