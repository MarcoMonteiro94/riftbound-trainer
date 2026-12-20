// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalStatsPayload } from "@/lib/stats/global";
import { StatsInvalidFilters, StatsView } from "@/app/stats/stats-view";
import StatsLoading from "@/app/stats/loading";
import StatsError from "@/app/stats/error";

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

const payload = (overrides: Partial<GlobalStatsPayload> = {}): GlobalStatsPayload => ({
  period: "30d",
  season: null,
  mode: "all",
  currentSeason: "2026-12",
  periodLabel: "Last 30 days (UTC)",
  totals: {
    matches: 25,
    activePlayers: 30,
    games: 50,
    wins: 25,
    losses: 25,
    winRate: 0.5,
    lowSample: false,
    notice: null,
  },
  byMode: {
    casual: { matches: 15, activePlayers: 20 },
    ranked: { matches: 10, activePlayers: 14 },
  },
  legends: [
    {
      legend: "Annie",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    },
    {
      legend: "Garen",
      games: 19,
      wins: 10,
      losses: 9,
      winRate: null,
      lowSample: false,
      notice: "Not enough games yet",
    },
    {
      legend: "Lux",
      games: 3,
      wins: 1,
      losses: 2,
      winRate: null,
      lowSample: true,
      notice: "Not enough games yet",
    },
  ],
  champions: [
    {
      champion: "Garen",
      games: 20,
      wins: 11,
      losses: 9,
      winRate: 0.55,
      lowSample: false,
      notice: null,
    },
  ],
  deckPairs: [],
  topDecks: [
    {
      name: "Annie Starter",
      legend: "Annie",
      champion: "Garen",
      source: "starter",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    },
    {
      name: "Renamed Deck",
      legend: "Annie",
      champion: "Jinx",
      source: "saved",
      games: 2,
      wins: 1,
      losses: 1,
      winRate: null,
      lowSample: true,
      notice: "Not enough games yet",
    },
  ],
  rankedDistribution: {
    season: "2026-12",
    totalPlayers: 4,
    buckets: [
      { key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999, count: 0 },
      { key: "1000-1099", label: "1000–1099", minRating: 1000, maxRating: 1099, count: 0 },
      { key: "1100-1199", label: "1100–1199", minRating: 1100, maxRating: 1199, count: 0 },
      { key: "1200-1299", label: "1200–1299", minRating: 1200, maxRating: 1299, count: 3 },
      { key: "1300-1399", label: "1300–1399", minRating: 1300, maxRating: 1399, count: 0 },
      { key: "1400-1499", label: "1400–1499", minRating: 1400, maxRating: 1499, count: 0 },
      { key: "1500-1599", label: "1500–1599", minRating: 1500, maxRating: 1599, count: 0 },
      { key: "1600-plus", label: "1600+", minRating: 1600, maxRating: null, count: 1 },
    ],
  },
  ...overrides,
});

const render = (element: React.ReactElement) => act(() => root.render(element));
const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

describe("StatsView (#1102)", () => {
  it("shows the title, UTC/privacy explanation, leaderboard link and filters bound to the URL params", () => {
    render(<StatsView data={payload()} />);
    expect(container.querySelector("h1")?.textContent).toBe("Global stats");
    expect(container.textContent).toContain("UTC");
    expect(container.textContent).toContain("No player names, accounts or deck lists");
    const leaderboardLink = query("stats-leaderboard-link");
    expect(leaderboardLink?.getAttribute("href")).toBe("/leaderboard");

    const form = query("stats-filters") as HTMLFormElement;
    expect(form.getAttribute("action")).toBe("/stats");
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("aria-label")).toBe("Stats filters");

    const period = query("period-select") as HTMLSelectElement;
    expect(period.name).toBe("period");
    expect(period.value).toBe("30d");
    expect([...period.options].map((option) => option.value)).toEqual([
      "7d",
      "30d",
      "season",
      "all",
    ]);
    expect([...period.options].map((option) => option.textContent)).toEqual([
      "Last 7 days (UTC)",
      "Last 30 days (UTC)",
      "Season (UTC)",
      "All time (UTC)",
    ]);
    expect(container.querySelector('label[for="stats-period"]')?.textContent).toBe("Period");

    const mode = query("mode-select") as HTMLSelectElement;
    expect(mode.name).toBe("mode");
    expect(mode.value).toBe("all");
    expect([...mode.options].map((option) => option.value)).toEqual(["all", "casual", "ranked"]);
    expect([...mode.options].map((option) => option.textContent)).toEqual([
      "All modes",
      "Casual",
      "Ranked",
    ]);
    expect(container.querySelector('label[for="stats-mode"]')?.textContent).toBe("Mode");

    const season = query("season-select") as HTMLSelectElement;
    expect(season.name).toBe("season");
    expect(season.value).toBe("2026-12");
    expect(season.getAttribute("aria-describedby")).toBe("stats-season-hint");
    expect(container.querySelector("#stats-season-hint")?.textContent).toContain(
      "Used when Period is Season.",
    );
    const seasonValues = [...season.options].map((option) => option.value);
    expect(seasonValues).toContain("2026-12");
    expect(seasonValues).toContain("2026-01");
    expect(seasonValues[0]).toBe("2026-12");
    expect(season.options[0]?.textContent).toBe("December 2026 (UTC)");
    expect(container.querySelector('label[for="stats-season"]')?.textContent).toBe("Season");

    expect(query("stats-apply")?.textContent).toBe("Apply filters");
    expect(query("stats-reset")?.getAttribute("href")).toBe("/stats");
  });

  it("shows the selected season in the selector for a season period and hides Reset on defaults", () => {
    render(
      <StatsView
        data={payload({
          period: "season",
          season: "2024-05",
          mode: "all",
          periodLabel: "May 2024 (UTC)",
        })}
      />,
    );
    const season = query("season-select") as HTMLSelectElement;
    expect(season.value).toBe("2024-05");
    expect([...season.options].map((option) => option.value)).toContain("2024-05");
    expect(query("stats-reset")).not.toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    render(
      <StatsView data={payload({ period: "all", mode: "all", periodLabel: "All time (UTC)" })} />,
    );
    expect(query("stats-reset")).toBeNull();
  });

  it("renders the summary cards, split and minimum-sample note with accessible text", () => {
    render(<StatsView data={payload()} />);
    expect(query("stats-card-matches")?.textContent).toContain("Matches");
    expect(query("stats-card-matches")?.textContent).toContain("25");
    expect(query("stats-card-players")?.textContent).toContain("30");
    expect(query("stats-card-games")?.textContent).toContain("25–25");
    expect(query("stats-totals-rate")?.textContent).toContain("50%");
    const split = query("stats-by-mode");
    expect(split?.textContent).toContain("Casual 15 matches · 20 active players");
    expect(split?.textContent).toContain("Ranked 10 matches · 14 active players");
    expect(split?.textContent).toContain("regardless of Mode");
    expect(query("stats-sample-note")?.textContent).toContain("20 or more games");
    expect(query("stats-sample-note")?.textContent).toContain("Low sample");
  });

  it("renders ranked legend tables with captions/scopes, W-L labels, win rate notice and Low sample", () => {
    render(<StatsView data={payload()} />);
    const section = query("stats-legends")!;
    expect(section.querySelector("h2")?.textContent).toBe("Most played legends");
    const table = query("stats-legends-table")!;
    expect(table.tagName).toBe("TABLE");
    expect(table.querySelector("caption")?.textContent).toContain("Most played legends");
    expect(table.querySelector("caption")?.textContent).toContain("Last 30 days (UTC)");
    expect([...table.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "Legend",
      "Games",
      "W–L",
      "Win rate",
    ]);
    for (const th of table.querySelectorAll("thead th")) {
      expect(th.getAttribute("scope")).toBe("col");
    }
    const rows = [...table.querySelectorAll('tbody tr[data-testid="stats-legends-row"]')];
    expect(rows.map((row) => row.getAttribute("data-name"))).toEqual(["Annie", "Garen", "Lux"]);
    for (const row of rows) {
      expect(row.querySelector('th[scope="row"]')?.textContent).toBeTruthy();
    }
    expect(rows[0]?.textContent).toContain("Annie");
    expect(rows[0]?.textContent).toContain("20");
    expect(rows[0]?.querySelector('[aria-label="12 wins, 8 losses"]')?.textContent).toBe("12–8");
    expect(rows[0]?.textContent).toContain("60%");
    expect(rows[0]?.textContent).not.toContain("Not enough games yet");
    expect(rows[0]?.textContent).not.toContain("Low sample");
    expect(rows[1]?.textContent).toContain("Not enough games yet");
    expect(rows[1]?.textContent).not.toContain("%");
    expect(rows[1]?.textContent).not.toContain("Low sample");
    expect(rows[2]?.textContent).toContain("Not enough games yet");
    expect(rows[2]?.textContent).toContain("Low sample");

    const cards = queryAll("stats-legends-card");
    expect(cards.map((card) => card.getAttribute("data-name"))).toEqual(["Annie", "Garen", "Lux"]);
    expect(cards[0]?.textContent).toContain("60%");
    expect(cards[1]?.textContent).toContain("Not enough games yet");
    expect(cards[2]?.textContent).toContain("Low sample");
  });

  it("renders champions and top decks with deck meta and never blocks", () => {
    render(<StatsView data={payload()} />);
    const champions = query("stats-champions-table")!;
    expect(champions.querySelector("caption")?.textContent).toContain("Most played champions");
    expect(champions.querySelector("tbody tr")?.textContent).toContain("Garen");
    expect(champions.querySelector("tbody tr")?.textContent).toContain("55%");

    const decks = query("stats-decks-table")!;
    const deckRows = [...decks.querySelectorAll('tbody tr[data-testid="stats-decks-row"]')];
    expect(deckRows).toHaveLength(2);
    expect(deckRows[0]?.textContent).toContain("Annie Starter");
    expect(deckRows[0]?.textContent).toContain("Annie · Garen");
    expect(deckRows[1]?.textContent).toContain("Renamed Deck");
    expect(deckRows[1]?.textContent).toContain("Annie · Jinx");
    expect(deckRows[1]?.textContent).toContain("Not enough games yet");
    expect(deckRows[1]?.textContent).toContain("Low sample");
  });

  it("renders ranked rating bars with visible labels and counts, not color alone", () => {
    render(<StatsView data={payload()} />);
    const section = query("stats-ranked-distribution")!;
    expect(section.querySelector("h2")?.textContent).toBe("Ranked rating distribution");
    expect(section.textContent).toContain("December 2026 (UTC)");
    expect(section.textContent).toContain("4 ranked players");
    const buckets = queryAll("rating-bucket");
    expect(buckets).toHaveLength(8);
    expect(buckets[0]?.getAttribute("data-bucket")).toBe("under-1000");
    expect(buckets[0]?.textContent).toContain("Under 1000");
    expect(buckets[0]?.textContent).toContain("0 players");
    expect(buckets[3]?.textContent).toContain("1200–1299");
    expect(buckets[3]?.textContent).toContain("3 players");
    expect(buckets[7]?.textContent).toContain("1600+");
    expect(buckets[7]?.textContent).toContain("1 player");
    const fills = [...section.querySelectorAll<HTMLElement>("[aria-hidden='true'] > span")];
    expect(fills[3]?.style.width).toBe("100%");
    expect(Number.parseFloat(fills[7]?.style.width ?? "")).toBeCloseTo(33.33, 1);
    expect(fills[0]?.style.width).toBe("0%");
  });

  it("omits the distribution for casual mode and shows an empty ranked note when nobody played ranked", () => {
    render(<StatsView data={payload({ mode: "casual", rankedDistribution: null })} />);
    expect(query("stats-ranked-distribution")).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    render(
      <StatsView
        data={payload({
          rankedDistribution: {
            season: "2026-11",
            totalPlayers: 0,
            buckets: [
              { key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999, count: 0 },
            ],
          },
        })}
      />,
    );
    expect(query("stats-ranked-empty")?.textContent).toContain("No ranked players this season");
    expect(queryAll("rating-bucket")).toHaveLength(0);
  });

  it("shows the totals minimum-sample notice without a misleading percentage", () => {
    render(
      <StatsView
        data={payload({
          totals: {
            matches: 2,
            activePlayers: 3,
            games: 4,
            wins: 2,
            losses: 2,
            winRate: null,
            lowSample: true,
            notice: "Not enough games yet",
          },
        })}
      />,
    );
    const rate = query("stats-totals-rate")!;
    expect(rate.textContent).toContain("Not enough games yet");
    expect(rate.textContent).not.toContain("%");
    expect(rate.textContent).toContain("Low sample");
  });

  it("shows the empty state with the exact heading, mode copy and Play CTA", () => {
    const emptyPayload = payload({
      totals: {
        matches: 0,
        activePlayers: 0,
        games: 0,
        wins: 0,
        losses: 0,
        winRate: null,
        lowSample: true,
        notice: "Not enough games yet",
      },
      mode: "casual",
      period: "7d",
      periodLabel: "Last 7 days (UTC)",
      legends: [],
      champions: [],
      topDecks: [],
      rankedDistribution: null,
    });
    render(<StatsView data={emptyPayload} />);
    expect(query("stats-empty")?.querySelector("h2")?.textContent).toBe("No matches yet");
    expect(query("stats-empty")?.textContent).toContain("casual matches");
    expect(query("stats-empty-cta")?.getAttribute("href")).toBe("/play");
    expect(query("stats-empty-cta")?.textContent).toBe("Play a match");
    expect(query("stats-legends")).toBeNull();
    expect(query("stats-summary")).toBeNull();
  });
});

describe("StatsInvalidFilters / loading / error (#1102)", () => {
  it("renders an alert with the validation message and a reset link", () => {
    render(<StatsInvalidFilters message="Period must be one of: 7d, 30d, season, all." />);
    const rootEl = query("stats-invalid-filters")!;
    expect(rootEl.querySelector('[role="alert"]')).not.toBeNull();
    expect(rootEl.textContent).toContain("Check your filters");
    expect(rootEl.textContent).toContain("Period must be one of: 7d, 30d, season, all.");
    expect(query("stats-invalid-reset")?.getAttribute("href")).toBe("/stats");
    expect(query("stats-invalid-reset")?.textContent).toBe("Reset filters");
  });

  it("renders a loading skeleton with aria-busy and a live status", () => {
    render(<StatsLoading />);
    const loading = query("stats-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelector('[role="status"]')?.textContent).toContain("Loading global stats");
    expect(queryAll("stats-skeleton-row")).toHaveLength(6);
  });

  it("renders the error boundary with one primary retry that calls reset", () => {
    const reset = vi.fn();
    render(<StatsError error={new Error("boom")} reset={reset} />);
    const error = query("stats-error")!;
    expect(error.querySelector('[role="alert"]')).not.toBeNull();
    expect(error.textContent).toContain("Couldn't load global stats");
    expect(error.textContent).toContain("Try again in a moment.");
    const back = [...error.querySelectorAll("a")].find(
      (link) => link.textContent === "Back to Home",
    );
    expect(back?.getAttribute("href")).toBe("/");
    const retry = query("stats-retry") as HTMLButtonElement;
    expect(retry.textContent).toBe("Try again");
    act(() => {
      retry.click();
    });
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
