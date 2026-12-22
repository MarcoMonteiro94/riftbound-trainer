// @vitest-environment jsdom
/**
 * `/you/matches/[id]` (#1311): o link direto abre a mesma linha da lista, já
 * aberta, e nada além do que a partida salvou.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redirectToLogin } from "@/lib/auth/client";
import YouMatchError from "@/app/you/matches/[id]/error";
import YouMatchLoading from "@/app/you/matches/[id]/loading";
import { YouMatchDetail } from "@/app/you/matches/[id]/you-match-detail";
import { YouPageSkeleton } from "@/app/you/you-skeleton";
import { ANNIE, DETAIL_FIXTURE, IRELIA, OLD_MATCH_FIXTURE, jsonResponse } from "./you-fixtures";

vi.mock("@/lib/auth/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/client")>();
  return { ...actual, redirectToLogin: vi.fn() };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ART = {
  [ANNIE]: "https://images.rifthunt.com/cards/annie.webp",
  [IRELIA]: "https://images.rifthunt.com/cards/irelia.webp",
};

let container: HTMLDivElement;
let root: Root;

const setOnline = (online: boolean) => {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
};

beforeEach(() => {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(redirectToLogin).mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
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

function stubDetail(respond: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async () => respond());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const render = async (matchId = DETAIL_FIXTURE.matchId) => {
  await act(async () => {
    root.render(<YouMatchDetail matchId={matchId} art={ART} />);
  });
  await flush();
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = (id: string) => query(id)?.textContent ?? "";
const state = () => query("you-match-detail")?.dataset.state;
const retry = async () => {
  const button = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "Try again",
  )!;
  await act(async () => {
    button.click();
  });
  await flush();
};

describe("match opened from a direct link", () => {
  it("shows the row of the match while it loads", async () => {
    stubDetail(() => new Promise<Response>(() => {}));
    await render();
    expect(state()).toBe("loading");
    const loading = query("you-match-loading")!;
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-label")).toBe("Loading the match");
    expect(container.querySelector("h1")?.textContent).toBe("Match");
    expect(query("you-match")).toBeNull();
  });

  it("opens the row already open, with the way back and no PII", async () => {
    const fetchMock = stubDetail(() =>
      jsonResponse({
        ...DETAIL_FIXTURE,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        opponentDeckList: ["Incinerate"],
      }),
    );
    await render();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/me/matches/${DETAIL_FIXTURE.matchId}`,
      expect.anything(),
    );
    expect(state()).toBe("ready");
    expect(container.querySelector("h1")?.textContent).toBe("Match against juke.box");
    const back = query("you-match-back")!;
    expect(back.getAttribute("href")).toBe("/you");
    expect(back.textContent).toBe("All your matches");
    // Linha aberta sem botão de fechar.
    expect(query("you-match")?.querySelector("button[aria-expanded]")).toBeNull();
    expect(text("you-match-score")).toBe("8–6");
    expect(text("you-match-panel")).toContain("Opening hand after replacing 1 card");
    expect(container.querySelectorAll('button[aria-label$=", see card"]')).toHaveLength(4);
    expect(text("you-match-panel")).toContain("You went second");
    expect(text("you-match-panel")).toContain("1,676 → 1,688");
    expect(text("you-match-panel")).toContain("Zaun Warrens, Ruined Monastery");
    expect(container.textContent).not.toContain("player@riftbound.test");
    expect(container.textContent).not.toContain("11111111-1111");
    expect(container.textContent).not.toContain("Incinerate");
    expect(container.textContent).not.toMatch(/replay/i);
  });

  it("shows no points for Casual and keeps a deleted deck as plain text", async () => {
    stubDetail(() =>
      jsonResponse({
        ...DETAIL_FIXTURE,
        mode: "casual",
        ratingDelta: null,
        ratings: null,
        details: { ...DETAIL_FIXTURE.details!, points: null, deckExists: false },
      }),
    );
    await render();
    const terms = [...container.querySelectorAll("dt")].map((node) => node.textContent);
    expect(terms).not.toContain("Points");
    expect(text("you-match-panel")).toContain("Annie, Dark Child (deleted)");
    expect(container.querySelector('a[href="/decks"]')).toBeNull();
  });

  it("names a deleted opponent", async () => {
    stubDetail(() => jsonResponse({ ...DETAIL_FIXTURE, opponent: null }));
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Match against Deleted player");
    expect(text("you-match")).toContain("Deleted player");
  });

  it("invents nothing for a match played before the details were saved", async () => {
    stubDetail(() => jsonResponse({ ...OLD_MATCH_FIXTURE, ratings: null, details: null }));
    await render(OLD_MATCH_FIXTURE.matchId);
    expect(text("you-match-score")).toBe("–");
    expect(text("you-match-panel")).toContain(
      "Played before we started saving scores, turns and hands.",
    );
    expect(text("you-match-panel")).not.toContain("Opening hand");
    const terms = [...container.querySelectorAll("dt")].map((node) => node.textContent);
    expect(terms).toEqual(["Length", "Ended", "Your deck"]);
  });

  it("says Match not found, the same for a missing and a foreign match", async () => {
    stubDetail(() => jsonResponse({ error: "not_found" }, 404));
    await render("foreign-other-account-match");
    expect(state()).toBe("notfound");
    expect(text("you-match-not-found")).toContain("Match not found");
    expect(query("you-match-not-found-back")?.getAttribute("href")).toBe("/you");
    expect(query("you-match-error")).toBeNull();
    expect(container.textContent).not.toContain("foreign-other-account-match");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
  });

  it("offers to try again when the match fails to load", async () => {
    let fail = true;
    const fetchMock = stubDetail(() =>
      fail ? jsonResponse({ error: "internal_error" }, 500) : jsonResponse(DETAIL_FIXTURE),
    );
    await render();
    expect(state()).toBe("error");
    expect(text("you-match-error")).toContain("Couldn’t load this match.");
    fail = false;
    await retry();
    expect(state()).toBe("ready");
    expect(query("you-match-error")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("says You’re offline when the match cannot be fetched without internet", async () => {
    stubDetail(() => Promise.reject(new TypeError("offline")));
    setOnline(false);
    await render();
    expect(state()).toBe("offline");
    expect(text("you-offline")).toContain("You’re offline");
    expect(query("you-match-error")).toBeNull();
  });

  it("sends an expired session to sign in", async () => {
    stubDetail(() => jsonResponse({ error: "unauthorized" }, 401));
    await render();
    expect(state()).toBe("expired");
    expect(redirectToLogin).toHaveBeenCalled();
    expect(text("you-session-expired")).toContain("Your session expired");
    expect(query("you-sign-in")?.getAttribute("href")).toContain("/login");
  });
});

describe("route states", () => {
  it("renders the loading shells of /you and of a match", () => {
    const you = renderToStaticMarkup(<YouPageSkeleton />);
    expect(you).toContain('data-testid="you-loading"');
    expect(you).toContain('aria-label="Loading your profile"');
    const match = renderToStaticMarkup(<YouMatchLoading />);
    expect(match).toContain('data-testid="you-match-loading"');
  });

  it("keeps a way out when the match page itself breaks", () => {
    const html = renderToStaticMarkup(<YouMatchError error={new Error("boom")} reset={() => {}} />);
    expect(html).toContain("Couldn’t load this match");
    expect(html).toContain('data-testid="you-match-page-retry"');
    expect(html).toContain('href="/you"');
    expect(html).not.toContain("boom");
  });
});
