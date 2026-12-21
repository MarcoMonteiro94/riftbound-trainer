// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaderboardScreen } from "@/app/leaderboard/leaderboard-screen";
import { LEADERBOARD_PAYLOAD } from "./stats-payloads";
import { jsonResponse } from "./you-fixtures";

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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = async (element: React.ReactElement) => {
  await act(async () => {
    root.render(element);
  });
  await flush();
};

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return Promise.resolve(handler(url, init));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const FILTERS = { season: "2026-12", limit: 50 } as const;

describe("LeaderboardScreen client loading (#1133)", () => {
  it("loads from the authenticated API, renders the view and drops unknown fields", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        ...LEADERBOARD_PAYLOAD,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        entries: LEADERBOARD_PAYLOAD.entries.map((entry, index) => ({
          ...entry,
          accountId: `22222222-2222-4222-822${index}-222222222222`,
        })),
        me: {
          ...LEADERBOARD_PAYLOAD.me,
          email: "player@riftbound.test",
          accountId: "11111111-1111-4111-8111-111111111111",
        },
      }),
    );
    await render(<LeaderboardScreen filters={FILTERS} />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/leaderboard?season=2026-12&limit=50");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: expect.anything(),
      }),
    );
    expect(container.querySelector("h1")?.textContent).toBe("Leaderboard");
    expect(query("leaderboard-table")).not.toBeNull();
    expect(queryAll("leaderboard-row")).toHaveLength(2);
    expect(query("your-rank-line")?.textContent).toBe("Your rank: #2");
    expect(query("leaderboard-you-link")?.getAttribute("href")).toBe("/you");
    expect(query("leaderboard-loading")).toBeNull();
    const text = container.textContent ?? "";
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111");
    expect(text).not.toContain("22222222-2222-4222-8222");
  });

  it("renders the accessible loading skeleton while fetching", async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(<LeaderboardScreen filters={FILTERS} />);
    });
    expect(query("leaderboard")?.getAttribute("data-state")).toBe("loading");
    expect(container.querySelector("h1")?.textContent).toBe("Leaderboard");
    const loading = query("leaderboard-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading leaderboard",
    );
    expect(queryAll("leaderboard-skeleton-row").length).toBeGreaterThan(3);
  });

  it("shows the empty state for a season with no ranked games", async () => {
    stubFetch(() => jsonResponse({ ...LEADERBOARD_PAYLOAD, entries: [], me: null }));
    await render(<LeaderboardScreen filters={FILTERS} />);
    expect(query("leaderboard-empty")?.textContent).toContain("No ranked games yet");
    expect(query("empty-cta")?.getAttribute("href")).toBe("/online?mode=ranked");
    expect(query("leaderboard-table")).toBeNull();
  });

  it("shows a retryable role=alert error and recovers on retry", async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? jsonResponse({ error: "internal_error" }, 500) : jsonResponse(LEADERBOARD_PAYLOAD),
    );
    await render(<LeaderboardScreen filters={FILTERS} />);
    const error = query("leaderboard-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Couldn't load the leaderboard");
    expect(error.textContent).toContain("Try again in a moment.");
    expect(container.textContent).not.toContain("internal_error");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(query("leaderboard-retry")?.textContent).toBe("Try again");
    expect(container.querySelector('a[href="/online"]')).not.toBeNull();

    fail = false;
    await act(async () => {
      (query("leaderboard-retry") as HTMLButtonElement).click();
    });
    await flush();
    expect(query("leaderboard-error")).toBeNull();
    expect(query("leaderboard-table")).not.toBeNull();
    expect(query("your-rank-line")?.textContent).toBe("Your rank: #2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed API payload as an error instead of rendering partial data", async () => {
    stubFetch(() =>
      jsonResponse({
        ...LEADERBOARD_PAYLOAD,
        entries: [{ ...LEADERBOARD_PAYLOAD.entries[0], rank: 0 }],
      }),
    );
    await render(<LeaderboardScreen filters={FILTERS} />);
    expect(query("leaderboard-error")?.getAttribute("role")).toBe("alert");
    expect(query("leaderboard-table")).toBeNull();
  });

  it("refetches with the season and limit passed from the URL when they change", async () => {
    const fetchMock = stubFetch((url) =>
      url.includes("season=2025-11")
        ? jsonResponse({
            ...LEADERBOARD_PAYLOAD,
            season: "2025-11",
            currentSeason: "2026-12",
            seasons: ["2026-12", "2025-11"],
            entries: [
              {
                ...LEADERBOARD_PAYLOAD.entries[0],
                rank: 1,
                displayName: "Past Champion",
                rating: 1800,
              },
            ],
            me: null,
          })
        : jsonResponse(LEADERBOARD_PAYLOAD),
    );
    await render(<LeaderboardScreen filters={FILTERS} />);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/leaderboard?season=2026-12&limit=50");

    await render(<LeaderboardScreen filters={{ season: "2025-11", limit: 25 }} />);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/leaderboard?season=2025-11&limit=25");
    expect((query("season-select") as HTMLSelectElement).value).toBe("2025-11");
    expect(query("leaderboard")?.textContent).toContain("November 2025");
  });
});
