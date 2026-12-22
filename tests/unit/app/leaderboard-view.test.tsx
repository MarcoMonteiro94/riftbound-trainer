// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";
import { LeaderboardInvalidSeason, LeaderboardView } from "@/app/leaderboard/leaderboard-view";
import LeaderboardLoading from "@/app/leaderboard/loading";
import LeaderboardError from "@/app/leaderboard/error";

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
  vi.restoreAllMocks();
});

const entry = (overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  rank: 1,
  displayName: "Player One",
  rating: 1350,
  peakRating: 1380,
  games: 12,
  wins: 8,
  losses: 4,
  legend: null,
  lastMatchAt: null,
  ...overrides,
});

const payload = (overrides: Partial<LeaderboardPayload> = {}): LeaderboardPayload => ({
  season: "2026-12",
  currentSeason: "2026-12",
  seasons: ["2026-12", "2025-11"],
  entries: [
    entry({
      rank: 1,
      displayName: "Rival Two",
      rating: 1500,
      peakRating: 1520,
      games: 15,
      wins: 10,
      losses: 5,
    }),
    entry({ rank: 2, displayName: "Player One", rating: 1350, peakRating: 1380 }),
    entry({
      rank: 3,
      displayName: "Rookie Player",
      rating: 1250,
      peakRating: 1260,
      games: 3,
      wins: 1,
      losses: 2,
    }),
  ],
  me: entry({ rank: 2, displayName: "Player One", rating: 1350, peakRating: 1380 }),
  players: 3,
  ahead: entry({
    rank: 1,
    displayName: "Rival Two",
    rating: 1500,
    peakRating: 1520,
    games: 15,
    wins: 10,
    losses: 5,
  }),
  ...overrides,
});

const render = (element: React.ReactElement) => act(() => root.render(element));
const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

describe("LeaderboardView (#1048)", () => {
  it("shows the title, UTC season explanation and season selector form", () => {
    render(<LeaderboardView data={payload()} />);
    expect(container.querySelector("h1")?.textContent).toBe("Leaderboard");
    expect(container.textContent).toContain("December 2026");
    expect(container.textContent).toContain("UTC");
    const form = query("season-form") as HTMLFormElement;
    expect(form.getAttribute("action")).toBe("/leaderboard");
    expect(form.getAttribute("method")).toBe("get");
    const select = query("season-select") as HTMLSelectElement;
    expect(select.getAttribute("name")).toBe("season");
    expect(select.value).toBe("2026-12");
    expect(container.querySelector('label[for="leaderboard-season"]')?.textContent).toBe("Season");
    expect(select.id).toBe("leaderboard-season");
    const options = [...select.options].map((option) => option.textContent);
    expect(options[0]).toBe("December 2026 · Current");
    expect(options[1]).toBe("November 2025");
    expect(container.textContent).toContain("December 2026 (2026-12)");
    expect(query("season-submit")?.textContent).toBe("View season");
    expect(query("leaderboard-you-link")?.getAttribute("href")).toBe("/you");
  });

  it("labels seasons in years 0001-0099 with their real year in the header, empty state and selector", () => {
    render(
      <LeaderboardView
        data={payload({
          season: "0099-12",
          currentSeason: "2026-12",
          seasons: ["2026-12", "0099-12", "0001-01"],
          entries: [],
          me: null,
        })}
      />,
    );
    expect(container.textContent).toContain("Top Ranked players for December 0099 (0099-12)");
    expect(container.textContent).toContain("Nobody has finished a Ranked match in December 0099.");
    expect(container.textContent).not.toContain("1999");
    const options = [...(query("season-select") as HTMLSelectElement).options].map(
      (option) => option.textContent,
    );
    expect(options).toEqual(["December 2026 · Current", "December 0099", "January 0001"]);
  });

  it("renders a semantic table with scopes, numbers, tier emblems and the user row", () => {
    render(<LeaderboardView data={payload()} />);
    const table = query("leaderboard-table")!;
    expect(table.tagName).toBe("TABLE");
    const caption = table.querySelector("caption");
    expect(caption?.textContent).toContain("December 2026");
    expect(caption?.textContent).toContain("UTC");
    const headers = [...table.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headers).toEqual(["Pos", "Player", "Rank", "Rating", "Games", "W–L", "Peak"]);
    for (const th of table.querySelectorAll("thead th")) {
      expect(th.getAttribute("scope")).toBe("col");
    }
    const rows = [...table.querySelectorAll("tbody tr")];
    expect(rows.map((row) => row.getAttribute("data-rank"))).toEqual(["1", "2", "3"]);
    expect(rows[0]?.textContent).toContain("#1");
    expect(rows[0]?.textContent).toContain("Rival Two");
    expect(rows[0]?.textContent).toContain("1500");
    expect(rows[0]?.textContent).toContain("15");
    expect(rows[0]?.textContent).toContain("10");
    expect(rows[0]?.textContent).toContain("5");
    expect(rows[0]?.textContent).toContain("1520");
    expect(rows[0]?.querySelector('[aria-label="10 wins, 5 losses"]')?.textContent).toBe("10–5");
    expect(rows[2]?.querySelector('[aria-label="1 win, 2 losses"]')?.textContent).toBe("1–2");
    expect(
      rows[0]?.querySelector('[data-testid="leaderboard-rank"]')?.getAttribute("data-tier"),
    ).toBe("silver");
    expect(rows[0]?.textContent).toContain("Silver");
    expect(
      rows[1]?.querySelector('[data-testid="leaderboard-rank"]')?.getAttribute("data-tier"),
    ).toBe("iron");
    expect(
      rows[2]?.querySelector('[data-testid="leaderboard-rank"]')?.getAttribute("data-tier"),
    ).toBe("rookie");
    expect(rows[2]?.textContent).toContain("Rookie");
    const meRows = [...table.querySelectorAll('tbody tr[data-me="true"]')];
    expect(meRows).toHaveLength(1);
    expect(meRows[0]?.getAttribute("data-rank")).toBe("2");
    expect(meRows[0]?.textContent).toContain("You");
    expect(query("your-rank-line")?.textContent).toBe("Your rank: #2");
    expect(query("your-rank")?.textContent).toContain("Player One");
    expect(query("your-rank")?.textContent).toContain("1380");
    expect(query("your-rank-tier")?.getAttribute("data-tier")).toBe("iron");
    expect(query("your-rank-name")?.textContent).toBe("Iron");
    expect(
      query("your-rank-progress")
        ?.querySelector('[role="progressbar"]')
        ?.getAttribute("aria-valuenow"),
    ).toBe("50");
  });

  it("renders the mobile card list with the same public data", () => {
    render(<LeaderboardView data={payload()} />);
    const list = query("leaderboard-list")!;
    expect(list.tagName).toBe("UL");
    const cards = queryAll("leaderboard-card");
    expect(cards).toHaveLength(3);
    expect(cards[0]?.textContent).toContain("#1");
    expect(cards[0]?.textContent).toContain("Rival Two");
    expect(cards[0]?.textContent).toContain("1500");
    expect(cards[0]?.textContent).toContain("1520");
    expect(cards[2]?.textContent).toContain("Rookie");
    expect(cards[1]?.getAttribute("data-me")).toBe("true");
    expect(cards[1]?.textContent).toContain("You");
  });

  it("marks only the viewer's row as You when players share a tied rank", () => {
    const tieMate = entry({
      rank: 2,
      displayName: "Tied Rival",
      rating: 1350,
      peakRating: 1350,
      games: 12,
      wins: 6,
      losses: 6,
    });
    const leader = entry({ rank: 1, displayName: "Leader", rating: 1500, peakRating: 1500 });
    render(
      <LeaderboardView
        data={payload({
          entries: [leader, entry({ rank: 2, displayName: "Player One" }), tieMate],
          me: entry({ rank: 2, displayName: "Player One" }),
          ahead: leader,
        })}
      />,
    );
    const rows = queryAll("leaderboard-row");
    expect(rows.map((row) => row.getAttribute("data-rank"))).toEqual(["1", "2", "2"]);
    expect(rows.map((row) => row.getAttribute("data-me"))).toEqual([null, "true", null]);
    expect(rows.filter((row) => row.textContent?.includes("You"))).toHaveLength(1);
  });

  it("shows the viewer rank outside the top page when the viewer is not listed", () => {
    render(
      <LeaderboardView
        data={payload({
          entries: [entry({ rank: 1, displayName: "Rival Two", rating: 1500 })],
          me: entry({
            rank: 7,
            displayName: "Player One",
            rating: 1210,
            games: 4,
            wins: 1,
            losses: 3,
          }),
        })}
      />,
    );
    expect(queryAll("leaderboard-row")).toHaveLength(1);
    expect(container.querySelector('tbody tr[data-me="true"]')).toBeNull();
    expect(query("your-rank-line")?.textContent).toBe("Your rank: #7");
    expect(query("your-rank")?.textContent).toContain("1210");
    expect(query("your-rank-name")?.textContent).toBe("Rookie");
  });

  it("offers a Play Ranked link when the viewer has no games but others do", () => {
    render(
      <LeaderboardView
        data={payload({
          entries: [entry({ rank: 1, displayName: "Rival Two", rating: 1500 })],
          me: null,
        })}
      />,
    );
    expect(query("your-rank")?.textContent).toContain(
      "You haven't played Ranked in December 2026.",
    );
    const link = query("your-rank")?.querySelector<HTMLAnchorElement>(
      'a[href="/online?mode=ranked"]',
    );
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("Play Ranked");
    expect(query("your-rank-line")).toBeNull();
  });

  it("shows the empty state with the ranked CTA and no table when nobody played", () => {
    render(<LeaderboardView data={payload({ entries: [], me: null, season: "2025-11" })} />);
    const empty = query("leaderboard-empty")!;
    expect(empty.textContent).toContain("No ranked games yet");
    expect(empty.textContent).toContain("November 2025");
    const cta = query("empty-cta") as HTMLAnchorElement;
    expect(cta.getAttribute("href")).toBe("/online?mode=ranked");
    expect(cta.textContent).toBe("Play Ranked");
    expect(query("leaderboard-table")).toBeNull();
    expect(query("leaderboard-list")).toBeNull();
    expect(query("your-rank")).toBeNull();
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
  });

  it("updates the selector when navigating from a past season back to the current one", () => {
    render(
      <LeaderboardView
        data={payload({
          season: "2025-11",
          currentSeason: "2026-12",
          seasons: ["2026-12", "2025-11"],
          entries: [entry({ rank: 1, displayName: "Other Season" })],
          me: null,
        })}
      />,
    );
    expect((query("season-select") as HTMLSelectElement).value).toBe("2025-11");
    render(<LeaderboardView data={payload()} />);
    expect((query("season-select") as HTMLSelectElement).value).toBe("2026-12");
  });

  it("keeps a past season selectable and links back to the current season", () => {
    render(
      <LeaderboardView
        data={payload({
          season: "2025-11",
          currentSeason: "2026-12",
          seasons: ["2026-12", "2025-11"],
          entries: [entry({ rank: 1, displayName: "Other Season" })],
          me: null,
        })}
      />,
    );
    const select = query("season-select") as HTMLSelectElement;
    expect(select.value).toBe("2025-11");
    const currentLink = query("current-season-link") as HTMLAnchorElement;
    expect(currentLink.getAttribute("href")).toBe("/leaderboard");
    expect(currentLink.textContent).toContain("Current season");
    expect(container.textContent).toContain("November 2025");
  });
});

describe("Leaderboard states (#1048)", () => {
  it("renders the invalid season alert with a link to the current season", () => {
    render(
      <LeaderboardInvalidSeason
        message="Season must use YYYY-MM (for example 2026-12)."
        currentSeason="2026-12"
      />,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Leaderboard");
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Season must use YYYY-MM");
    const link = query("invalid-season-current") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/leaderboard");
    expect(link.textContent).toContain("View current season");
  });

  it("renders an accessible loading skeleton with reserved space", () => {
    render(<LeaderboardLoading />);
    const loading = query("leaderboard-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading leaderboard",
    );
    expect(
      container.querySelectorAll('[data-testid="leaderboard-skeleton-row"]').length,
    ).toBeGreaterThan(3);
  });

  it("renders the error boundary with Try again wired to reset and a safe message", () => {
    const reset = vi.fn();
    render(<LeaderboardError error={new Error("secret sql detail")} reset={reset} />);
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Couldn't load the leaderboard");
    expect(container.textContent).not.toContain("secret sql detail");
    const button = query("leaderboard-retry") as HTMLButtonElement;
    expect(button.textContent).toBe("Try again");
    act(() => button.click());
    expect(reset).toHaveBeenCalledTimes(1);
    expect(container.querySelector('a[href="/online"]')).not.toBeNull();
  });
});
