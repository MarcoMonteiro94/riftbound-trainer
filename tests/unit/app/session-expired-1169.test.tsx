// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isUnauthorizedError, loginPathForPage, redirectToLogin } from "@/lib/auth/client";
import { YouView } from "@/app/you/you-view";
import { YouMatchDetail } from "@/app/you/matches/[id]/you-match-detail";
import { StatsScreen } from "@/app/stats/stats-screen";
import { LeaderboardScreen } from "@/app/leaderboard/leaderboard-screen";
import { DEFAULT_YOU_FILTERS, type YouFilters } from "@/app/you/you-data";
import { MATCH_FIXTURE, STATS_FIXTURE, jsonResponse } from "./you-fixtures";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/auth/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/client")>();
  return { ...actual, redirectToLogin: vi.fn() };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  window.history.replaceState({}, "", "/");
  vi.mocked(redirectToLogin).mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const waitUntil = async (predicate: () => boolean, timeoutMs = 500) => {
  const started = Date.now();
  while (!predicate() && Date.now() - started < timeoutMs) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

type FetchHandler = (url: string) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    return Promise.resolve(handler(url));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const PROFILE = { displayName: "Player One", premium: false } as const;
const CURRENT_SEASON = "2026-12";

async function render(element: React.ReactElement) {
  await act(async () => {
    root.render(element);
  });
  await flush();
}

const unauthorized = () =>
  jsonResponse({ error: "unauthorized", message: "Sign in to continue." }, 401);

const filters: YouFilters = { mode: "ranked", period: "30d" };

describe("client login redirect helper (#1169)", () => {
  it("preserves the current path and query in a safe internal next", () => {
    expect(loginPathForPage({ pathname: "/you", search: "?mode=ranked&period=30d" })).toBe(
      `/login?next=${encodeURIComponent("/you?mode=ranked&period=30d")}`,
    );
    expect(loginPathForPage({ pathname: "/you/matches/abc", search: "" })).toBe(
      `/login?next=${encodeURIComponent("/you/matches/abc")}`,
    );
  });

  it("treats only status 401 as an expired session", () => {
    expect(isUnauthorizedError({ status: 401 })).toBe(true);
    expect(isUnauthorizedError({ status: 500 })).toBe(false);
    expect(isUnauthorizedError(new Error("boom"))).toBe(false);
    expect(isUnauthorizedError(null)).toBe(false);
  });
});

describe("expired session state on /you, /stats, /leaderboard and match detail (#1169)", () => {
  it("/you redirects to login on an initial 401 instead of offering retry", async () => {
    window.history.replaceState({}, "", "/you?mode=ranked&period=30d");
    stubFetch(() => unauthorized());
    await render(<YouView profile={PROFILE} filters={filters} currentSeason={CURRENT_SEASON} />);
    await waitUntil(() => query("you-session-expired") !== null);
    expect(query("you-session-expired")).not.toBeNull();
    expect(query("you-error")).toBeNull();
    expect(query("you-retry")).toBeNull();
    expect(query("you-session-expired")?.textContent).toContain("Your session has expired");
    expect(query("you-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/you?mode=ranked&period=30d")}`,
    );
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("/you redirects to login when Load more gets a 401 and does not keep the retry error", async () => {
    let expired = false;
    stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
      if (url.includes("cursor=cursor-page-2")) {
        return expired ? unauthorized() : jsonResponse({ items: [], nextCursor: null });
      }
      return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: "cursor-page-2" });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    await waitUntil(() => query("you-load-more") !== null);
    expired = true;
    await act(async () => {
      (query("you-load-more") as HTMLButtonElement).click();
    });
    await waitUntil(() => query("you-session-expired") !== null);
    expect(query("you-session-expired")).not.toBeNull();
    expect(query("you-more-error")).toBeNull();
    expect(query("you-error")).toBeNull();
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("/stats shows the session expired state with Sign in preserving the URL (#1290)", async () => {
    window.history.replaceState({}, "", "/stats?period=season&season=2031-03");
    stubFetch(() => unauthorized());
    await render(
      <StatsScreen
        filters={{ tab: "tier", mode: "all", period: "season", season: "2031-03", legend: null }}
      />,
    );
    await waitUntil(() => query("stats-session-expired") !== null);
    expect(query("stats")?.getAttribute("data-state")).toBe("unauthorized");
    expect(query("stats-error")).toBeNull();
    expect(query("stats-retry")).toBeNull();
    expect(query("stats-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/stats?period=season&season=2031-03")}`,
    );
    expect(redirectToLogin).not.toHaveBeenCalled();
  });

  it("/stats shows the session expired state when Try again gets a 401", async () => {
    let expired = false;
    stubFetch(() => (expired ? unauthorized() : jsonResponse({ error: "internal_error" }, 500)));
    window.history.replaceState({}, "", "/stats?period=season&season=2031-03");
    await render(
      <StatsScreen
        filters={{ tab: "tier", mode: "all", period: "season", season: "2031-03", legend: null }}
      />,
    );
    await waitUntil(() => query("stats-error") !== null);
    expect(redirectToLogin).not.toHaveBeenCalled();
    expired = true;
    await act(async () => {
      (query("stats-retry") as HTMLButtonElement).click();
    });
    await waitUntil(() => query("stats-session-expired") !== null);
    expect(query("stats-session-expired")).not.toBeNull();
    expect(query("stats-error")).toBeNull();
    expect(query("stats-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/stats?period=season&season=2031-03")}`,
    );
    expect(redirectToLogin).not.toHaveBeenCalled();
  });

  it("/leaderboard shows the session expired state and redirects on 401", async () => {
    window.history.replaceState({}, "", "/leaderboard");
    stubFetch(() => unauthorized());
    await render(<LeaderboardScreen currentSeason="2026-12" art={{}} />);
    await waitUntil(() => query("leaderboard-session-expired") !== null);
    expect(query("leaderboard")?.getAttribute("data-state")).toBe("unauthorized");
    expect(query("leaderboard-error")).toBeNull();
    expect(query("leaderboard-retry")).toBeNull();
    expect(query("leaderboard-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/leaderboard")}`,
    );
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("/leaderboard redirects to login when Try again gets a 401", async () => {
    let expired = false;
    stubFetch(() => (expired ? unauthorized() : jsonResponse({ error: "internal_error" }, 500)));
    await render(<LeaderboardScreen currentSeason="2026-12" art={{}} />);
    await waitUntil(() => query("leaderboard-error") !== null);
    expect(redirectToLogin).not.toHaveBeenCalled();
    expired = true;
    await act(async () => {
      (query("leaderboard-retry") as HTMLButtonElement).click();
    });
    await waitUntil(() => query("leaderboard-session-expired") !== null);
    expect(query("leaderboard-session-expired")).not.toBeNull();
    expect(query("leaderboard-error")).toBeNull();
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("match detail redirects to login on 401 and keeps the match path in next", async () => {
    const matchId = MATCH_FIXTURE.matchId;
    window.history.replaceState({}, "", `/you/matches/${matchId}`);
    stubFetch(() => unauthorized());
    await render(<YouMatchDetail matchId={matchId} />);
    await waitUntil(() => query("you-match-session-expired") !== null);
    expect(query("you-match-session-expired")).not.toBeNull();
    expect(query("you-match-error")).toBeNull();
    expect(query("you-match-retry")).toBeNull();
    expect(query("you-match-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent(`/you/matches/${matchId}`)}`,
    );
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("keeps transient 500 errors retryable (no redirect)", async () => {
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse({ error: "internal_error" }, 500);
      return jsonResponse({ items: [], nextCursor: null });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    await waitUntil(() => query("you-error") !== null);
    expect(redirectToLogin).not.toHaveBeenCalled();
    expect(query("you-retry")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
