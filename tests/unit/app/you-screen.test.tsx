// @vitest-environment jsdom
/**
 * `/you` no cliente (#1311): o Cartão do jogador com um filtro só na URL e
 * todos os estados do protótipo aprovado (dados, carregamento e falha).
 */
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redirectToLogin } from "@/lib/auth/client";
import { YouScreen } from "@/app/you/you-screen";
import type { UserStats } from "@/app/you/you-data";
import {
  ANNIE,
  DETAIL_FIXTURE,
  IRELIA,
  JINX,
  MATCH_FIXTURE,
  OLD_MATCH_FIXTURE,
  STATS_FIXTURE,
  TEEMO,
  jsonResponse,
  matchList,
} from "./you-fixtures";

vi.mock("@/lib/auth/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/client")>();
  return { ...actual, redirectToLogin: vi.fn() };
});

// O Next mantém useSearchParams em dia com pushState e com o voltar do navegador.
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (onChange) => {
        const push = window.history.pushState.bind(window.history);
        window.history.pushState = (...args) => {
          push(...args);
          onChange();
        };
        window.addEventListener("popstate", onChange);
        return () => {
          window.history.pushState = push;
          window.removeEventListener("popstate", onChange);
        };
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 18:00 UTC: o fim da temporada não depende do fuso de quem roda o teste.
const NOW = Date.UTC(2026, 11, 22, 18, 0);
const LOCAL_NOW = `${new Date(NOW).getHours()}:00`;
const ART = {
  [ANNIE]: "https://images.rifthunt.com/cards/annie.webp",
  [JINX]: "https://images.rifthunt.com/cards/jinx.webp",
  [TEEMO]: "https://images.rifthunt.com/cards/teemo.webp",
  [IRELIA]: "https://images.rifthunt.com/cards/irelia.webp",
};

interface Api {
  stats: (url: URL) => Response | Promise<Response>;
  matches: (url: URL) => Response | Promise<Response>;
  detail: (id: string) => Response | Promise<Response>;
  readonly requests: string[];
}

const api: Api = {
  stats: () => jsonResponse(STATS_FIXTURE),
  matches: () => jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null }),
  detail: () => jsonResponse(DETAIL_FIXTURE),
  requests: [],
};

let container: HTMLDivElement;
let root: Root;

const setOnline = (online: boolean) => {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.history.replaceState(null, "", "/you");
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
  api.stats = () => jsonResponse(STATS_FIXTURE);
  api.matches = () => jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
  api.detail = () => jsonResponse(DETAIL_FIXTURE);
  api.requests.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      api.requests.push(input);
      const url = new URL(input, "http://localhost");
      if (url.pathname === "/api/me/stats") return api.stats(url);
      if (url.pathname === "/api/me/matches") return api.matches(url);
      return api.detail(decodeURIComponent(url.pathname.split("/").at(-1)!));
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(redirectToLogin).mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = async () => {
  for (let turn = 0; turn < 3; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const render = async () => {
  await act(async () => {
    root.render(<YouScreen playerName="Player One" currentSeason="2026-12" art={ART} />);
  });
  await flush();
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];
const text = (id: string) => query(id)?.textContent ?? "";
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node.textContent?.trim() === name,
  );
const click = async (element: Element | null | undefined) => {
  expect(element, "element to click").toBeTruthy();
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
};
const chooseSeason = async (value: string) => {
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Season"]')!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
};
/** Só os botões dourados: no máximo um na tela. */
const gold = () => container.querySelectorAll(".btn-primary").length;
const statsWith = (override: Partial<UserStats>) => () =>
  jsonResponse({ ...STATS_FIXTURE, ...override });
const noMatches = () => jsonResponse({ items: [], nextCursor: null });
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

describe("player card with a full season", () => {
  it("shows the header, the card, the line, the Legends and the matches", async () => {
    api.matches = () => jsonResponse({ items: matchList(12), nextCursor: "c2" });
    await render();

    expect(query("you")?.dataset.state).toBe("ready");
    expect(container.querySelector("h1")?.textContent).toBe("You");
    expect(text("you-subtitle")).toBe("December 2026 · 65 matches · season ends in 9d 5h");
    expect(query("you-leaderboard-link")?.getAttribute("href")).toBe("/leaderboard");
    expect(query("you-stats-link")?.getAttribute("href")).toBe("/stats");

    expect(text("you-profile-name")).toBe("Player One");
    expect(text("you-card")).toContain("Plays Annie, Dark Child most");
    expect(text("you-rank")).toContain("#34 Gold");
    expect(query("you-position-link")?.getAttribute("href")).toBe("/leaderboard");
    expect(text("you-points")).toBe("1,688");
    expect(query("you-rank-bar")?.getAttribute("aria-label")).toBe("12 points to Platinum");
    expect(text("you-rank")).toContain("1,600");
    expect(text("you-rank")).toContain("12 to Platinum");

    expect(text("you-stat-record")).toContain("39–26");
    expect(text("you-stat-winrate")).toContain("60%");
    expect(text("you-stat-peak")).toContain("1,702");
    expect(text("you-stat-streak")).toContain("2 wins");
    expect(query("you-last10")?.getAttribute("aria-label")).toBe(
      "Last 10, oldest first: win, loss, loss, loss, loss, loss, win, loss, win, win",
    );

    expect(container.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toContain(
      "Ranked points from 1,500 to 1,688 over 3 matches.",
    );
    expect(queryAll("you-legend").map((node) => node.textContent)).toEqual([
      "AnnieAnnie, Dark Child20–1557%",
      "JinxJinx burn v311–569%",
      "TeemoMushroom season3–03 matches",
    ]);

    expect(queryAll("you-match")).toHaveLength(12);
    expect(text("you-matches-record")).toBe("39–26");
    expect(button("Show 12 more")).toBeTruthy();
    expect(gold()).toBe(0);
    // Uma de cada, nesta ordem: os números não reiniciam a busca das partidas.
    expect(api.requests).toEqual([
      "/api/me/stats?mode=all&season=2026-12",
      "/api/me/matches?mode=all&season=2026-12&limit=12",
    ]);
  });

  it("shows one row with the opponent, the Legends, score, points, length and local time", async () => {
    await render();
    const row = query("you-match")!;
    expect(row.textContent).toContain("juke.box");
    expect(row.textContent).toContain("Annie vs Irelia");
    expect(row.textContent).toContain("8–6");
    expect(row.textContent).toContain("+12");
    expect(row.textContent).toContain("11 turns, 22 min");
    expect(row.textContent).toContain("Today");
    expect(row.textContent).toContain("15:19");
    expect(row.querySelector("button")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("marks Casual, a missing score, a lost match and a deleted opponent", async () => {
    api.matches = () =>
      jsonResponse({
        items: [
          { ...MATCH_FIXTURE, mode: "casual", ratingDelta: null, opponent: null },
          OLD_MATCH_FIXTURE,
        ],
        nextCursor: null,
      });
    await render();
    const [casual, old] = queryAll("you-match");
    expect(casual?.textContent).toContain("Deleted player");
    expect(casual?.textContent).toContain("Casual");
    expect(old?.textContent).toContain("−11");
    expect(old?.textContent).toContain("26 min");
    expect(old?.textContent).not.toContain("turns");
    expect(old?.querySelector('[data-testid="you-match-score"]')?.textContent).toBe("–");
  });
});

describe("one filter for the whole screen, kept in the URL", () => {
  it("asks stats and matches for the mode and season and dims while loading", async () => {
    await render();
    const gate = deferred();
    api.stats = async () => {
      await gate.promise;
      return jsonResponse({ ...STATS_FIXTURE, totals: { games: 50, wins: 30, losses: 20 } });
    };
    await click(button("Ranked"));
    expect(window.location.search).toBe("?mode=ranked");
    expect(button("Ranked")?.getAttribute("aria-pressed")).toBe("true");
    // O conteúdo anterior fica na tela, apagado, até os números novos chegarem.
    expect(query("you-content")?.getAttribute("aria-busy")).toBe("true");
    expect(query("you-loading")).toBeNull();
    await act(async () => gate.release());
    await flush();
    expect(query("you-content")?.getAttribute("aria-busy")).toBeNull();
    expect(text("you-subtitle")).toContain("50 Ranked matches");
    expect(api.requests).toContain("/api/me/stats?mode=ranked&season=2026-12");
    expect(api.requests).toContain("/api/me/matches?mode=ranked&season=2026-12&limit=12");
  });

  it("offers the seasons from the API and All time", async () => {
    await render();
    const options = [...container.querySelectorAll('select[aria-label="Season"] option')].map(
      (node) => node.textContent,
    );
    expect(options).toEqual(["December 2026", "November 2026", "All time"]);
    await chooseSeason("all");
    expect(window.location.search).toBe("?season=all");
    expect(api.requests).toContain("/api/me/stats?mode=all&season=all");
    expect(text("you-subtitle")).toContain("All time");
  });

  it("reads the filter of a shared link and goes back with the browser", async () => {
    window.history.replaceState(null, "", "/you?mode=casual&season=2026-11");
    await render();
    expect(api.requests[0]).toBe("/api/me/stats?mode=casual&season=2026-11");
    await act(async () => {
      window.history.replaceState(null, "", "/you");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await flush();
    expect(api.requests).toContain("/api/me/stats?mode=all&season=2026-12");
  });

  it("filters the matches by Legend, toggles off and keeps it in the URL", async () => {
    await render();
    await click(queryAll("you-legend")[1]);
    expect(window.location.search).toBe("?legend=jinx-loose-cannon");
    expect(queryAll("you-legend")[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(api.requests).toContain(
      "/api/me/matches?mode=all&season=2026-12&legend=Jinx+-+Loose+Cannon&limit=12",
    );
    expect(text("you-matches-record")).toBe("11–5");
    const chip = container.querySelector('[aria-label="Stop filtering by Jinx"]');
    expect(chip?.textContent).toContain("Playing Jinx");
    await click(chip);
    expect(window.location.search).toBe("");
    // A tela não pede os números de novo por causa da Legend.
    expect(api.requests.filter((url) => url.startsWith("/api/me/stats"))).toHaveLength(1);
  });

  it("explains a filter the link got wrong", async () => {
    window.history.replaceState(null, "", "/you?mode=bogus");
    await render();
    expect(query("you")?.dataset.state).toBe("invalid");
    expect(text("you-invalid-filters")).toContain("Mode must be All, Casual or Ranked.");
    expect(api.requests).toEqual([]);
    await click(button("Show all matches"));
    expect(window.location.search).toBe("");
    expect(query("you")?.dataset.state).toBe("ready");
  });
});

describe("data states of the prototype", () => {
  it("swaps Peak for Matches and hides the line under Casual, keeping the rank", async () => {
    window.history.replaceState(null, "", "/you?mode=casual");
    api.stats = statsWith({ points: [], totals: { games: 15, wins: 9, losses: 6 } });
    await render();
    expect(query("you-chart")).toBeNull();
    expect(query("you-stat-peak")).toBeNull();
    expect(text("you-stat-matches")).toContain("15");
    expect(text("you-rank")).toContain("#34 Gold");
  });

  it("waits for 10 matches to show a win rate", async () => {
    api.stats = statsWith({
      totals: { games: 3, wins: 2, losses: 1 },
      last10: ["win", "loss", "win"],
      legends: [{ legend: ANNIE, games: 3, wins: 2, losses: 1, lastDeckName: "Annie" }],
      ranked: { ...STATS_FIXTURE.ranked!, position: 4 },
    });
    await render();
    expect(text("you-stat-winrate")).toBe("Win rate–after 10 matches");
    expect(queryAll("you-legend")[0]?.textContent).toContain("3 matches");
    expect(query("you-last10")?.getAttribute("aria-label")).toBe(
      "Last 3, oldest first: win, loss, win",
    );
  });

  it("invites to Ranked when only Casual was played, with one gold button", async () => {
    api.stats = statsWith({
      totals: { games: 6, wins: 2, losses: 4 },
      ranked: null,
      points: [],
    });
    await render();
    expect(text("you-rank")).toContain("No rank yet");
    expect(text("you-rank")).toContain("Everyone starts at 1,500 points, in Silver.");
    expect(
      [...container.querySelectorAll("a")].find((a) => a.textContent === "Play Ranked"),
    ).toHaveProperty("pathname", "/online");
    expect(query("you-chart")).toBeNull();
    expect(text("you-stat-peak")).toContain("–");
    expect(gold()).toBe(1);
  });

  it("keeps last season on the card when the new one has no match yet", async () => {
    api.stats = (url) =>
      url.searchParams.get("season") === "2026-11"
        ? jsonResponse({ ...STATS_FIXTURE, season: "2026-11", seasonEndsAt: undefined })
        : jsonResponse({
            ...STATS_FIXTURE,
            totals: { games: 0, wins: 0, losses: 0 },
            streak: null,
            last10: [],
            legends: [],
            points: [],
            ranked: null,
            previous: {
              season: "2026-11",
              position: 41,
              points: 1631,
              peak: 1652,
              totals: { games: 37, wins: 23, losses: 14 },
              last10: ["win", "loss"],
            },
          });
    api.matches = (url) =>
      url.searchParams.get("limit") === "1"
        ? jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null })
        : noMatches();
    await render();
    const card = text("you-card");
    expect(card).toContain("Last played Annie, Dark Child");
    expect(card).toContain("No rank this season yet");
    expect(card).toContain("You finished November at #41, Gold. Everyone is back to 1,500 points.");
    expect(card).toContain("November 2026");
    expect(text("you-stat-record")).toContain("23–14");
    expect(text("you-stat-winrate")).toContain("62%");
    expect(text("you-stat-peak")).toContain("1,652");
    expect(text("you-stat-matches")).toContain("37");
    expect(text("you-matches")).toContain("The season just started");
    expect(text("you-matches")).toContain("Your first match of December shows up here.");
    expect(gold()).toBe(1);
    await click(button("See November 2026"));
    expect(window.location.search).toBe("?season=2026-11");
  });

  it("shows the never played card with no filter and no match list", async () => {
    api.stats = statsWith({
      totals: { games: 0, wins: 0, losses: 0 },
      streak: null,
      last10: [],
      legends: [],
      points: [],
      ranked: null,
      seasons: ["2026-12"],
    });
    api.matches = noMatches;
    await render();
    expect(query("you")?.dataset.state).toBe("new");
    expect(text("you-subtitle")).toBe("December 2026 · no matches yet · season ends in 9d 5h");
    expect(text("you-card")).toContain(
      "Play your first online match and this card gets your Legend, your rank and your record.",
    );
    expect(container.querySelector('select[aria-label="Season"]')).toBeNull();
    expect(query("you-matches")).toBeNull();
    expect(query("you-legends")).toBeNull();
    const links = [...container.querySelectorAll("a.btn")].map((node) => [
      node.textContent,
      node.getAttribute("href"),
    ]);
    expect(links).toEqual(
      expect.arrayContaining([
        ["Play online", "/online"],
        ["Play vs Bot", "/practice?vs=bot"],
      ]),
    );
    expect(gold()).toBe(1);
  });

  it("shows the final position of a past season, with its peak by the bar", async () => {
    window.history.replaceState(null, "", "/you?season=2026-11");
    api.stats = statsWith({
      season: "2026-11",
      seasonEndsAt: undefined,
      ranked: { ...STATS_FIXTURE.ranked!, season: "2026-11", position: 41, final: true },
    });
    await render();
    expect(text("you-subtitle")).toBe("November 2026 · 65 matches");
    expect(text("you-rank")).toContain("Final position");
    expect(text("you-rank")).toContain("Peak 1,702");
    expect(query("you-position-link")?.getAttribute("href")).toBe("/leaderboard?season=2026-11");
  });

  it("says Top rank when there is no next rank", async () => {
    api.stats = statsWith({ ranked: { ...STATS_FIXTURE.ranked!, position: 1, points: 2105 } });
    await render();
    expect(text("you-rank")).toContain("Top rank");
    expect(query("you-rank-bar")?.getAttribute("aria-label")).toBe("Top rank");
  });

  it("says which filter has no result and clears it", async () => {
    window.history.replaceState(null, "", "/you?mode=casual");
    api.stats = statsWith({
      totals: { games: 0, wins: 0, losses: 0 },
      streak: null,
      last10: [],
      legends: [],
      points: [],
    });
    api.matches = (url) =>
      url.searchParams.get("limit") === "1"
        ? jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null })
        : noMatches();
    await render();
    expect(text("you-matches")).toContain("No matches here");
    expect(text("you-matches")).toContain("No Casual matches in December 2026.");
    expect(text("you-stat-record")).toContain("–");
    expect(query("you-last10")).toBeNull();
    await click(button("Show all matches"));
    expect(window.location.search).toBe("");
  });

  it("keeps a long name whole", async () => {
    await act(async () => {
      root.render(
        <YouScreen
          playerName="Maximiliano de Albuquerque Santos"
          currentSeason="2026-12"
          art={ART}
        />,
      );
    });
    await flush();
    expect(text("you-profile-name")).toBe("Maximiliano de Albuquerque Santos");
  });
});

describe("loading states", () => {
  it("does not ask again for the matches that are on their way", async () => {
    const slow = deferred();
    api.matches = () => slow.promise.then(() => jsonResponse({ items: [], nextCursor: null }));
    await render();
    expect(api.requests.filter((url) => url.startsWith("/api/me/matches"))).toHaveLength(1);
    await act(async () => slow.release());
    await flush();
    expect(api.requests).toHaveLength(2);
  });

  it("draws the skeleton of the card until the numbers and the matches arrive", async () => {
    const gate = deferred();
    api.matches = async () => {
      await gate.promise;
      return noMatches();
    };
    await render();
    const skeleton = query("you-loading")!;
    expect(skeleton.getAttribute("role")).toBe("status");
    expect(skeleton.getAttribute("aria-label")).toBe("Loading your profile");
    expect(skeleton.querySelector('[data-testid="you-card-skeleton"]')).not.toBeNull();
    expect(query("you")?.dataset.state).toBe("loading");
    await act(async () => gate.release());
    await flush();
    expect(query("you-loading")).toBeNull();
  });

  it("appends 12 more and shows Loading while they come", async () => {
    const gate = deferred();
    api.matches = async (url) => {
      if (url.searchParams.get("cursor") === null) {
        return jsonResponse({ items: matchList(12), nextCursor: "c2" });
      }
      await gate.promise;
      return jsonResponse({ items: matchList(12, 12), nextCursor: "c3" });
    };
    await render();
    await click(button("Show 12 more"));
    const loading = button("Loading")!;
    expect(loading.disabled).toBe(true);
    expect(loading.getAttribute("aria-busy")).toBe("true");
    await act(async () => gate.release());
    await flush();
    expect(queryAll("you-match")).toHaveLength(24);
    expect(api.requests).toContain("/api/me/matches?mode=all&season=2026-12&limit=12&cursor=c2");
  });

  it("asks for what is left on the last page and drops the button after it", async () => {
    api.stats = statsWith({ totals: { games: 15, wins: 9, losses: 6 } });
    api.matches = (url) =>
      url.searchParams.get("cursor") === null
        ? jsonResponse({ items: matchList(12), nextCursor: "c2" })
        : jsonResponse({ items: matchList(3, 12), nextCursor: null });
    await render();
    await click(button("Show 3 more"));
    expect(queryAll("you-match")).toHaveLength(15);
    expect(query("you-show-more")).toBeNull();
  });
});

describe("failure states", () => {
  const down = () => jsonResponse({ error: "internal_error" }, 500);

  it("tells that nothing loaded and tries again", async () => {
    api.stats = down;
    api.matches = down;
    await render();
    expect(query("you")?.dataset.state).toBe("error");
    expect(text("you-error")).toContain("Couldn’t load your profile");
    expect(text("you-error")).toContain("Your matches are safe. It’s usually back in a moment.");
    expect(gold()).toBe(1);
    api.stats = () => jsonResponse(STATS_FIXTURE);
    api.matches = () => jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
    await click(button("Try again"));
    expect(query("you")?.dataset.state).toBe("ready");
    expect(queryAll("you-match")).toHaveLength(1);
  });

  it("keeps the matches when only the numbers failed", async () => {
    api.stats = down;
    await render();
    expect(text("you-card")).toContain("Your rank and record didn’t load. Your matches are below.");
    expect(queryAll("you-match")).toHaveLength(1);
    expect(query("you-chart")).toBeNull();
    expect(query("you-legends")).toBeNull();
    expect(text("you-matches-record")).toBe("");
    api.stats = () => jsonResponse(STATS_FIXTURE);
    await click(button("Try again"));
    expect(text("you-rank")).toContain("#34 Gold");
  });

  it("keeps the card when only the matches failed", async () => {
    api.matches = down;
    await render();
    expect(text("you-rank")).toContain("#34 Gold");
    expect(text("you-matches")).toContain("Couldn’t load your matches");
    expect(text("you-matches")).toContain("Your rank and record above are fine.");
    api.matches = () => jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
    await click(button("Try again"));
    expect(queryAll("you-match")).toHaveLength(1);
  });

  it("keeps the loaded matches when Show more fails", async () => {
    api.matches = (url) =>
      url.searchParams.get("cursor") === null
        ? jsonResponse({ items: matchList(12), nextCursor: "c2" })
        : down();
    await render();
    await click(button("Show 12 more"));
    const alert = query("you-more-error")!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe("Couldn’t load more matches.");
    expect(queryAll("you-match")).toHaveLength(12);
    api.matches = () => jsonResponse({ items: matchList(12, 12), nextCursor: null });
    await click(button("Try again"));
    expect(queryAll("you-match")).toHaveLength(24);
  });

  it("explains that the profile needs internet when nothing was loaded", async () => {
    setOnline(false);
    api.stats = () => Promise.reject(new TypeError("offline"));
    api.matches = () => Promise.reject(new TypeError("offline"));
    await render();
    expect(query("you")?.dataset.state).toBe("offline");
    expect(text("you-offline")).toContain("You’re offline");
    expect(text("you-offline")).toContain(
      "Your rank and matches need internet. You can still play against the bot.",
    );
    expect(
      [...container.querySelectorAll("a")].find((a) => a.textContent === "Play vs Bot"),
    ).toBeTruthy();
    expect(gold()).toBe(1);
  });

  it("keeps the numbers and dates them when the internet drops", async () => {
    await render();
    await act(async () => setOnline(false));
    await flush();
    expect(text("you-offline-note")).toBe(
      `You’re offline. These are your numbers from ${LOCAL_NOW}.`,
    );
    expect(queryAll("you-match")).toHaveLength(1);
    await act(async () => setOnline(true));
    await flush();
    expect(query("you-offline-note")).toBeNull();
  });

  it("shows the expired session and sends to sign in", async () => {
    window.history.replaceState(null, "", "/you?mode=ranked&period=30d");
    api.stats = () => jsonResponse({ error: "unauthorized" }, 401);
    await render();
    expect(query("you")?.dataset.state).toBe("expired");
    expect(text("you-session-expired")).toContain("Your session expired");
    expect(text("you-session-expired")).toContain("Sign in again and you’ll come back here.");
    expect(query("you-sign-in")?.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/you?mode=ranked&period=30d")}`,
    );
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("treats a 401 of Show more as an expired session", async () => {
    api.matches = (url) =>
      url.searchParams.get("cursor") === null
        ? jsonResponse({ items: matchList(12), nextCursor: "c2" })
        : jsonResponse({ error: "unauthorized" }, 401);
    await render();
    await click(button("Show 12 more"));
    expect(query("you")?.dataset.state).toBe("expired");
    expect(query("you-more-error")).toBeNull();
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("updates the numbers without flashing when the tab comes back", async () => {
    await render();
    const gate = deferred();
    api.stats = async () => {
      await gate.promise;
      return jsonResponse({ ...STATS_FIXTURE, totals: { games: 66, wins: 40, losses: 26 } });
    };
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();
    expect(query("you-loading")).toBeNull();
    expect(query("you-content")?.getAttribute("aria-busy")).toBeNull();
    expect(text("you-subtitle")).toContain("65 matches");
    await act(async () => gate.release());
    await flush();
    expect(text("you-subtitle")).toContain("66 matches");
  });

  it("keeps the numbers on screen when the background refresh fails", async () => {
    await render();
    api.stats = down;
    api.matches = down;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();
    expect(query("you")?.dataset.state).toBe("ready");
    expect(queryAll("you-match")).toHaveLength(1);
  });
});

describe("a match opens in place", () => {
  it("shows the hand, turn order, length, ending, points, battlefields and deck", async () => {
    await render();
    await click(query("you-match")!.querySelector("button[aria-expanded]"));
    const panel = query("you-match-panel")!;
    expect(panel.dataset.state).toBe("ready");
    expect(panel.textContent).toContain("Opening hand after replacing 1 card");
    expect(
      [...panel.querySelectorAll("button[aria-haspopup='dialog']")].map((node) =>
        node.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Traveling Merchant, see card",
      "Tideturner, see card",
      "Rebuke, see card",
      "Gust, see card",
    ]);
    expect(panel.textContent).toContain("Turn orderYou went second");
    expect(panel.textContent).toContain("Length11 turns, 22 min");
    expect(panel.textContent).toContain("EndedYou reached 8 points");
    expect(panel.textContent).toContain("Points1,676 → 1,688");
    expect(panel.textContent).toContain("BattlefieldsZaun Warrens, Ruined Monastery");
    expect(panel.textContent).toContain("Your deckAnnie, Dark Child");
    expect(panel.querySelector('a[href="/decks"]')?.textContent).toBe("Annie, Dark Child");
    expect(panel.textContent).not.toContain("Replay");
  });

  it("opens one match at a time and closes it again", async () => {
    api.matches = () => jsonResponse({ items: matchList(3), nextCursor: null });
    await render();
    const toggles = () => [...container.querySelectorAll("button[aria-expanded]")];
    await click(toggles()[0]);
    await click(toggles()[1]);
    expect(queryAll("you-match-panel")).toHaveLength(1);
    expect(toggles().map((node) => node.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    await click(toggles()[1]);
    expect(queryAll("you-match-panel")).toHaveLength(0);
  });

  it("waits for the match, then says it failed and tries again", async () => {
    const gate = deferred();
    api.detail = async () => {
      await gate.promise;
      return jsonResponse({ error: "internal_error" }, 500);
    };
    await render();
    await click(query("you-match")!.querySelector("button[aria-expanded]"));
    expect(query("you-match-panel")?.dataset.state).toBe("loading");
    expect(query("you-match-panel")?.getAttribute("aria-label")).toBe("Loading the match");
    await act(async () => gate.release());
    await flush();
    expect(query("you-match-panel")?.dataset.state).toBe("error");
    expect(text("you-match-panel")).toContain("Couldn’t load this match.");
    api.detail = () => jsonResponse(DETAIL_FIXTURE);
    await click(button("Try again"));
    expect(query("you-match-panel")?.dataset.state).toBe("ready");
  });

  it("says what an old match did not save, without inventing it", async () => {
    api.matches = () => jsonResponse({ items: [OLD_MATCH_FIXTURE], nextCursor: null });
    api.detail = () => jsonResponse({ ...OLD_MATCH_FIXTURE, ratings: null, details: null });
    await render();
    await click(query("you-match")!.querySelector("button[aria-expanded]"));
    const panel = text("you-match-panel");
    expect(panel).toContain("Played before we started saving scores, turns and hands.");
    expect(panel).toContain("Length26 min");
    expect(panel).toContain("EndedThey reached the Victory Score");
    expect(panel).not.toContain("Opening hand");
    expect(panel).not.toContain("Turn order");
    expect(panel).not.toContain("Battlefields");
  });

  it("shows a deleted deck as text and a kept hand", async () => {
    api.detail = () =>
      jsonResponse({
        ...DETAIL_FIXTURE,
        reason: "concede",
        details: { ...DETAIL_FIXTURE.details!, mulliganCount: 0, deckExists: false },
      });
    await render();
    await click(query("you-match")!.querySelector("button[aria-expanded]"));
    const panel = query("you-match-panel")!;
    expect(panel.textContent).toContain("Opening hand kept as dealt");
    expect(panel.textContent).toContain("EndedThey conceded");
    expect(panel.textContent).toContain("Annie, Dark Child (deleted)");
    expect(panel.querySelector('a[href="/decks"]')).toBeNull();
  });
});
