// @vitest-environment jsdom
/**
 * Tela do pódio (#1300): cada estado do protótipo aprovado a partir do payload
 * público, sem rede. Estados de carregamento, erro e URL ficam em
 * `leaderboard-screen.test.tsx`.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";
import { LeaderboardView, type LeaderboardViewProps } from "@/app/leaderboard/leaderboard-view";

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

const NOW = Date.UTC(2026, 11, 22, 11, 0);

const entry = (overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  rank: 1,
  displayName: "mirella.deck",
  rating: 2141,
  peakRating: 2160,
  games: 97,
  wins: 72,
  losses: 25,
  legend: "Irelia - Blade Dancer",
  lastMatchAt: "2026-12-20T21:14:00.000Z",
  ...overrides,
});

const second = entry({ rank: 2, displayName: "tideturner_77", rating: 2087, legend: null });
const third = entry({ rank: 3, displayName: "Hexgate Ana", rating: 2012, lastMatchAt: null });
const ahead = entry({ rank: 4, displayName: "juke.box", rating: 1691 });
const me = entry({
  rank: 5,
  displayName: "Player One",
  rating: 1688,
  peakRating: 1700,
  games: 9,
  wins: 6,
  losses: 3,
});
const PLAYERS = [entry(), second, third, ahead, me];

const payload = (overrides: Partial<LeaderboardPayload> = {}): LeaderboardPayload => ({
  season: "2026-12",
  currentSeason: "2026-12",
  seasons: ["2026-12", "2026-11"],
  entries: PLAYERS,
  me,
  players: PLAYERS.length,
  ahead,
  ...overrides,
});

const actions = {
  onSearch: vi.fn(),
  onLegend: vi.fn(),
  onSeason: vi.fn(),
  onClear: vi.fn(),
};

const render = (props: Partial<LeaderboardViewProps> = {}) =>
  act(() =>
    root.render(
      <LeaderboardView
        data={payload()}
        art={{ "Irelia - Blade Dancer": "https://images.rifthunt.com/cards/irelia.webp" }}
        now={NOW}
        legend=""
        search=""
        offlineSince={null}
        refreshing={false}
        {...actions}
        {...props}
      />,
    ),
  );

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];
const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const button = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => text(candidate) === label,
  );

describe("leaderboard view (#1300)", () => {
  it("heads the page with the season, the player count and the time left", () => {
    render();
    expect(text(container.querySelector("h1"))).toBe("Leaderboard");
    expect(text(container.querySelector("header p"))).toBe(
      "Ranked, December 2026 · 5 players · ends in 9d 13h",
    );
    const season = container.querySelector<HTMLSelectElement>('select[aria-label="Season"]')!;
    expect([...season.options].map((option) => option.textContent)).toEqual([
      "December 2026",
      "November 2026",
    ]);
    const legend = container.querySelector<HTMLSelectElement>('select[aria-label="Legend"]')!;
    expect([...legend.options].map((option) => option.textContent)).toEqual([
      "All Legends",
      "Irelia",
    ]);
    expect(container.querySelector('input[type="search"]')?.getAttribute("placeholder")).toBe(
      "Search player",
    );
  });

  it("puts 2nd, 1st and 3rd on the podium with named medals and the Legend art", () => {
    render();
    const slots = queryAll("podium-slot");
    expect(slots.map((slot) => text(slot.querySelector("b")))).toEqual([
      "tideturner_77",
      "mirella.deck",
      "Hexgate Ana",
    ]);
    expect(
      slots.map((slot) => slot.querySelector('[role="img"]')?.getAttribute("aria-label")),
    ).toEqual(["Second place", "First place", "Third place"]);
    expect(slots[1]?.querySelector("img")?.getAttribute("alt")).toBe("Irelia");
    // Sem Legend registrada: só o travessão naquele campo, sem arte.
    expect(slots[0]?.querySelector("img")).toBeNull();
    expect(text(slots[0])).toContain("—");
    expect(text(slots[1])).toContain("2,141");
    expect(slots[1]?.querySelector("b")?.getAttribute("title")).toBe("mirella.deck");
  });

  it("gives tied players the same medal", () => {
    render({ data: payload({ entries: [entry(), entry({ displayName: "twin" })], me: null }) });
    expect(
      queryAll("podium-slot").map((slot) =>
        slot.querySelector('[role="img"]')?.getAttribute("aria-label"),
      ),
    ).toEqual(["First place", "First place", "Third place"]);
  });

  it("shows an open spot for a place nobody took", () => {
    render({ data: payload({ entries: [entry(), second], players: 2, me: null, ahead: null }) });
    const slots = queryAll("podium-slot");
    expect(text(slots[2])).toBe("3Open spotNo one yet");
    expect(query("leaderboard-list")).toBeNull();
  });

  it("tells you your position, the way to the next rank and who to pass", () => {
    render();
    const card = query("leaderboard-me")!;
    expect(text(card)).toContain("Your position");
    expect(text(card)).toContain("#5 Gold");
    expect(text(card)).toContain("1,688");
    expect(card.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "12 points to Platinum",
    );
    expect(text(card)).toContain("3 points behind juke.box");
    expect(text(card)).toContain("#4, the next one to pass");
    const play = card.querySelector("a.btn-primary");
    expect(text(play)).toBe("Play Ranked");
    expect(play?.getAttribute("href")).toBe("/online?mode=ranked");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
  });

  it("says who is right behind when you are first", () => {
    render({ data: payload({ me: entry(), ahead: null }) });
    expect(text(query("leaderboard-me"))).toContain("You lead by 54 points");
    expect(text(query("leaderboard-me"))).toContain("tideturner_77 is right behind");
  });

  it("says who you are tied with", () => {
    render({ data: payload({ ahead: { ...ahead, rating: 1688 } }) });
    expect(text(query("leaderboard-me"))).toContain("Tied with juke.box");
  });

  it("invites you to play when you have no Ranked match this season", () => {
    render({ data: payload({ me: null, ahead: null }) });
    const card = query("leaderboard-me")!;
    expect(text(card)).toContain("You haven’t played Ranked this season");
    expect(text(card)).toContain("Everyone starts at 1,500 points, in Silver.");
    expect(text(card.querySelector("a.btn-primary"))).toBe("Play Ranked");
  });

  it("shows a past season as a final result", () => {
    render({ data: payload({ season: "2026-11" }) });
    expect(text(container.querySelector("header p"))).toBe(
      "Ranked, November 2026 · 5 players · final result",
    );
    const card = query("leaderboard-me")!;
    expect(text(card)).toContain("Your final position");
    expect(text(card)).toContain("Peak 1,700, 6–3 in 9 games");
    expect(text(card)).toContain("Points went back to 1,500 on December 1");
    expect(container.querySelector(".btn-primary")).toBeNull();
    act(() => button("See this season")!.click());
    expect(actions.onSeason).toHaveBeenCalledWith("2026-12");
  });

  it("does not invite you to play a season that is over", () => {
    render({ data: payload({ season: "2026-11", me: null, ahead: null }) });
    expect(text(query("leaderboard-me"))).toContain("You didn’t play Ranked that season");
    expect(container.querySelector(".btn-primary")).toBeNull();
    expect(button("See this season")).toBeDefined();
  });

  it("lists everyone from the 4th with rank, points, record and win rate", () => {
    render();
    const rows = queryAll("leaderboard-row");
    expect(rows).toHaveLength(2);
    const [fourth, mine] = rows;
    expect(text(fourth)).toContain("juke.box");
    expect(text(fourth)).toContain("Irelia");
    expect(text(fourth)).toContain("Gold");
    expect(text(fourth)).toContain("1,691");
    expect(text(fourth)).toContain("72–25");
    expect(text(fourth)).toContain("74.2%");
    expect(mine?.getAttribute("data-me")).toBe("true");
    expect(text(mine)).toContain("You");
    // Menos de 10 partidas: sem % de vitórias.
    expect(mine?.querySelector('[title="Shows from 10 games"]')?.textContent).toBe("–");
    expect(fourth?.querySelector("b")?.getAttribute("title")).toBe("juke.box");
  });

  it("opens one row at a time with the details", () => {
    render();
    const rows = () => queryAll("leaderboard-row").map((row) => row.querySelector("button")!);
    expect(rows().map((row) => row.getAttribute("aria-expanded"))).toEqual(["false", "false"]);
    act(() => rows()[0]!.click());
    expect(rows().map((row) => row.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
    const details = queryAll("leaderboard-row")[0]!.querySelector("dl")!;
    expect(rows()[0]!.getAttribute("aria-controls")).toBe(details.id);
    expect(text(details)).toContain("Peak2,160");
    expect(text(details)).toContain("Games97");
    expect(text(details)).toContain("Most playedIrelia, Blade Dancer");
    expect(text(details)).toMatch(/Last matchDec 20, \d\d:14/);
    act(() => rows()[1]!.click());
    expect(rows().map((row) => row.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
    act(() => rows()[1]!.click());
    expect(container.querySelector("dl")).toBeNull();
  });

  it("keeps a dash only in the field that has no record", () => {
    const old = entry({ rank: 4, displayName: "old", legend: null, lastMatchAt: null });
    render({ data: payload({ entries: [entry(), second, third, old], me: null }) });
    const row = queryAll("leaderboard-row")[0]!;
    act(() => row.querySelector("button")!.click());
    expect(text(row.querySelector("dl"))).toContain("Most played—");
    expect(text(row.querySelector("dl"))).toContain("Last match—");
    expect(text(row.querySelector("small"))).toBe("—");
  });

  const crowd = Array.from({ length: 120 }, (_, index) =>
    entry({ rank: index + 1, displayName: `p${index + 1}`, rating: 3000 - index }),
  );

  it("cuts the list at 100 and keeps your row at the end", () => {
    render({ data: payload({ entries: crowd, players: 143, me: crowd[110], ahead: crowd[109] }) });
    const rows = queryAll("leaderboard-row");
    expect(rows).toHaveLength(98);
    expect(rows.at(-1)?.getAttribute("data-me")).toBe("true");
    expect(text(query("leaderboard-list"))).toContain("···");
    expect(text(query("leaderboard-list"))).toContain("Showing the top 100 of 143.");
    expect(text(query("leaderboard-list"))).toContain("Search covers the top 120.");
  });

  it("promises that search finds everyone only when the whole season was loaded", () => {
    render({ data: payload({ entries: crowd, players: 120, me: null }) });
    expect(text(query("leaderboard-list"))).toContain(
      "Showing the top 100 of 120. Search finds everyone.",
    );
  });

  it("hides the podium while searching and keeps the real position", () => {
    render({ search: "one" });
    expect(query("leaderboard-podium")).toBeNull();
    expect(query("leaderboard-me")).toBeNull();
    const rows = queryAll("leaderboard-row");
    expect(rows).toHaveLength(1);
    expect(text(rows[0]?.querySelector("button"))).toMatch(/^5Player One|^5/);
  });

  it("re-ranks inside the chosen Legend", () => {
    render({ legend: "irelia-blade-dancer" });
    // tideturner_77 não tem Legend: Hexgate Ana vira a 2ª.
    expect(queryAll("podium-slot").map((slot) => text(slot.querySelector("b")))).toEqual([
      "Hexgate Ana",
      "mirella.deck",
      "juke.box",
    ]);
  });

  it("says what was filtered when nothing matches and clears it", () => {
    render({ search: "zz", legend: "irelia-blade-dancer" });
    const none = query("leaderboard-none")!;
    expect(text(none)).toContain("No players found");
    expect(text(none)).toContain("No one called “zz” played Irelia most this season.");
    act(() => button("Clear filters")!.click());
    expect(actions.onClear).toHaveBeenCalledTimes(1);
  });

  it("says when nobody has played the season yet", () => {
    render({ data: payload({ entries: [], me: null, ahead: null, players: 0 }) });
    const empty = query("leaderboard-empty")!;
    expect(text(empty)).toContain("No Ranked matches this season yet");
    expect(text(empty)).toContain(
      "The season started on December 1. The first player to finish a match takes first place.",
    );
    expect(text(container.querySelector("header p"))).toContain("0 players");
    expect(empty.querySelector("a.btn-primary")?.getAttribute("href")).toBe("/online?mode=ranked");
    act(() => button("See November")!.click());
    expect(actions.onSeason).toHaveBeenCalledWith("2026-11");
  });

  it("says a past season with no Ranked matches does not exist", () => {
    render({
      data: payload({ season: "2019-01", entries: [], me: null, ahead: null, players: 0 }),
    });
    expect(text(query("invalid-season"))).toContain("That season doesn’t exist");
    expect(text(query("invalid-season"))).toContain(
      "The link points to a season with no Ranked matches.",
    );
    expect(text(container.querySelector("header p"))).toBe("Ranked, December 2026");
    act(() => button("See this season")!.click());
    expect(actions.onSeason).toHaveBeenCalledWith("2026-12");
  });

  it("labels past years 0001-0099 with their real year (#1115)", () => {
    render({ data: payload({ season: "0099-12", seasons: ["2026-12", "0099-12"] }) });
    expect(text(container.querySelector("header p"))).toContain("Ranked, December 0099");
    expect(container.textContent).not.toContain("1999");
  });

  it("warns that the ranking is stale and stops Play Ranked when offline", () => {
    const loaded = new Date(2026, 11, 22, 10, 31).getTime();
    render({ offlineSince: loaded, now: loaded + 60_000 });
    expect(text(container.querySelector('[role="status"]'))).toBe(
      "You’re offline. This is the last ranking, from today at 10:31.",
    );
    expect(button("Play Ranked")?.disabled).toBe(true);
  });

  it("marks the board busy while the next one loads", () => {
    render({ refreshing: true });
    expect(query("leaderboard-board")?.getAttribute("aria-busy")).toBe("true");
  });

  it("never repeats a row key between identical players", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const twin = entry({
      rank: 4,
      displayName: "Player",
      rating: 1500,
      peakRating: 1500,
      games: 12,
      wins: 6,
      losses: 6,
      lastMatchAt: null,
    });
    render({
      data: payload({
        entries: [entry(), second, third, { ...twin }, { ...twin }],
        me: twin,
        ahead: third,
      }),
    });
    expect(queryAll("leaderboard-row")).toHaveLength(2);
    expect(queryAll("leaderboard-row").filter((row) => row.dataset.me === "true")).toHaveLength(1);
    act(() => queryAll("leaderboard-row")[1]!.querySelector("button")!.click());
    expect(container.querySelectorAll("dl")).toHaveLength(1);
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key|unique "key"/);
  });
});
