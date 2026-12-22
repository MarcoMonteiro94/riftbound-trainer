// @vitest-environment jsdom
/**
 * `/leaderboard` no cliente (#1133, #1300): busca na API, temporada e Legend na
 * URL, carregando, demorando, erro, sem internet e link quebrado.
 */
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaderboardScreen } from "@/app/leaderboard/leaderboard-screen";
import { LEADERBOARD_PAYLOAD } from "./stats-payloads";
import { jsonResponse } from "./you-fixtures";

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

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.history.replaceState(null, "", "/leaderboard");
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

const screen = () => (
  <LeaderboardScreen
    currentSeason="2026-12"
    art={{ "Irelia - Blade Dancer": "https://images.rifthunt.com/cards/irelia.webp" }}
  />
);

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const render = async () => {
  await act(async () => {
    root.render(screen());
  });
  await flush();
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];
const select = (label: string) =>
  container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
const choose = async (label: string, value: string) => {
  await act(async () => {
    const element = select(label);
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
};
const click = async (element: Element | null | undefined) => {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
};

const DECEMBER = {
  ...LEADERBOARD_PAYLOAD,
  seasons: ["2026-12", "2026-11"],
  entries: LEADERBOARD_PAYLOAD.entries.map((entry, index) =>
    index === 0 ? { ...entry, legend: "Irelia - Blade Dancer" } : entry,
  ),
};
const NOVEMBER = {
  ...DECEMBER,
  season: "2026-11",
  entries: DECEMBER.entries.slice(0, 1),
  me: null,
  players: 1,
};

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return Promise.resolve(handler(url, init));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const seasons = (url: string) => jsonResponse(url.includes("season=2026-11") ? NOVEMBER : DECEMBER);

describe("leaderboard screen (#1300)", () => {
  it("loads the whole board for the current season and drops unknown fields", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        ...DECEMBER,
        email: "player@riftbound.test",
        entries: DECEMBER.entries.map((entry) => ({
          ...entry,
          accountId: "22222222-2222-4222-8222-222222222222",
        })),
      }),
    );
    await render();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/leaderboard?season=2026-12&limit=500");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
    );
    expect(query("leaderboard")?.getAttribute("data-state")).toBe("ready");
    expect(query("leaderboard-podium")).not.toBeNull();
    expect(container.textContent).not.toContain("player@riftbound.test");
    expect(container.textContent).not.toContain("22222222-2222");
  });

  it("shows the skeleton while loading and says so when it takes too long", async () => {
    vi.useFakeTimers();
    stubFetch(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(screen());
    });
    expect(query("leaderboard")?.getAttribute("data-state")).toBe("loading");
    expect(query("leaderboard-loading")?.getAttribute("aria-busy")).toBe("true");
    expect(query("leaderboard-loading")?.getAttribute("aria-label")).toBe("Loading leaderboard");
    expect(container.querySelector("header p")?.textContent).toBe("Ranked, December 2026");
    expect(container.textContent).not.toContain("Still loading");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(container.textContent).toContain("Still loading. This is taking longer than usual.");
  });

  it("keeps the filters when it could not load and tries again", async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? jsonResponse({ error: "internal_error" }, 500) : jsonResponse(DECEMBER),
    );
    window.history.replaceState(null, "", "/leaderboard?legend=irelia-blade-dancer");
    await render();
    const error = query("leaderboard-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Couldn’t load the leaderboard");
    expect(error.textContent).toContain("The server didn’t answer. Your filters are kept.");
    expect(select("Legend").value).toBe("irelia-blade-dancer");
    expect(container.textContent).not.toContain("internal_error");

    fail = false;
    await click(query("leaderboard-retry"));
    expect(query("leaderboard-error")).toBeNull();
    expect(query("leaderboard-podium")).not.toBeNull();
    expect(select("Legend").value).toBe("irelia-blade-dancer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed payload as a load failure", async () => {
    stubFetch(() => jsonResponse({ ...DECEMBER, entries: [{ nope: true }] }));
    await render();
    expect(query("leaderboard-error")).not.toBeNull();
  });

  it("keeps the season and the Legend in the URL and restores them on back", async () => {
    stubFetch(seasons);
    await render();
    await choose("Legend", "irelia-blade-dancer");
    expect(window.location.search).toBe("?legend=irelia-blade-dancer");
    await choose("Season", "2026-11");
    // Outra temporada: o filtro de Legend começa de novo.
    expect(window.location.search).toBe("?season=2026-11");
    expect(container.querySelector("header p")?.textContent).toContain("November 2026");

    await act(async () => {
      window.history.replaceState(null, "", "/leaderboard?legend=irelia-blade-dancer");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await flush();
    expect(select("Season").value).toBe("2026-12");
    expect(select("Legend").value).toBe("irelia-blade-dancer");
    expect(container.querySelector("header p")?.textContent).toContain("December 2026");

    await choose("Legend", "");
    expect(window.location.search).toBe("");
  });

  it("keeps the last board, dimmed, while the next season loads", async () => {
    let release: (response: Response) => void = () => {};
    stubFetch((url) =>
      url.includes("season=2026-11")
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : jsonResponse(DECEMBER),
    );
    await render();
    await choose("Season", "2026-11");
    expect(select("Season").value).toBe("2026-11");
    expect(query("leaderboard-board")?.getAttribute("aria-busy")).toBe("true");
    expect(query("leaderboard-loading")).toBeNull();
    await act(async () => {
      release(jsonResponse(NOVEMBER));
    });
    await flush();
    expect(query("leaderboard-board")?.getAttribute("aria-busy")).toBe("false");
    expect(queryAll("leaderboard-row")).toHaveLength(0);
    expect(queryAll("podium-slot")).toHaveLength(3);
  });

  it("searches as you type and clears the filters", async () => {
    stubFetch(seasons);
    await render();
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    const type = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type("nobody");
    expect(query("leaderboard-none")).not.toBeNull();
    await click(query("leaderboard-none")?.querySelector("button"));
    expect(query("leaderboard-none")).toBeNull();
    expect(input.value).toBe("");
  });

  it("shows a broken season link without asking the API", async () => {
    const fetchMock = stubFetch(seasons);
    window.history.replaceState(null, "", "/leaderboard?season=2026-13");
    await render();
    expect(query("invalid-season")?.textContent).toContain("That season doesn’t exist");
    expect(fetchMock).not.toHaveBeenCalled();
    await click(query("invalid-season")?.querySelector("button"));
    expect(window.location.search).toBe("");
    expect(query("leaderboard-podium")).not.toBeNull();
  });

  it("warns when the connection drops and reloads when it returns", async () => {
    let online = true;
    vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => online);
    const fetchMock = stubFetch(seasons);
    await render();
    await act(async () => {
      online = false;
      window.dispatchEvent(new Event("offline"));
    });
    await flush();
    expect(container.textContent).toContain("You’re offline. This is the last ranking, from today");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      online = true;
      window.dispatchEvent(new Event("online"));
    });
    await flush();
    expect(container.textContent).not.toContain("You’re offline");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
