/**
 * E2E de `/you` e `/you/matches/[id]` (S7, #1101): sessão autenticada real
 * (mock Supabase de E2E), dados de API isolados e determinísticos via
 * interceptação de `/api/me/*` (contrato S6), filtros/paginação/cursor,
 * detalhe, 404 de outra conta, erro/retry, loading, viewports dark/light,
 * acessibilidade e screenshots. Nada é escrito em banco de produção.
 */
import { expect, test, type Page } from "@playwright/test";

const DAY_MS = 86_400_000;
const PAGE_SIZE = 20;
const NOW = Date.now();
const FOREIGN_MATCH_ID = "99999999-9999-4999-8999-999999999999";

interface MockDeckSummary {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly source?: "starter" | "saved" | "custom";
}

interface MockMatch {
  readonly matchId: string;
  readonly mode: "casual" | "ranked";
  readonly result: "win" | "loss";
  readonly opponentName: string;
  readonly yourDeck: MockDeckSummary;
  readonly opponentDeck: MockDeckSummary;
  readonly durationMs: number;
  readonly startedAtMs: number;
  readonly finishedAtMs: number;
  readonly reason: "concede" | "victory";
  readonly ratingDelta: number | null;
}

function seasonFor(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

const MATCHES: readonly MockMatch[] = Array.from({ length: 24 }, (_, index) => {
  const ranked = index % 2 === 0;
  const win = index % 3 !== 2;
  const daysAgo = index * 2;
  const durationMs = 125_000 + index * 1_000;
  const finishedAtMs = NOW - daysAgo * DAY_MS - 60_000;
  const startedAtMs = finishedAtMs - durationMs;
  return {
    matchId: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    mode: ranked ? "ranked" : "casual",
    result: win ? "win" : "loss",
    opponentName: `Rival ${index + 1}`,
    yourDeck:
      index % 2 === 0
        ? {
            name: "Annie Burn",
            legend: "Annie - Dark Child",
            champion: "Annie - Fiery",
            source: "saved",
          }
        : {
            name: "Garen Starter",
            legend: "Garen - Commander",
            champion: "Garen - Might of Demacia",
            source: "starter",
          },
    opponentDeck: {
      name: "Lux Control",
      legend: "Lux - Lady of Luminosity",
      champion: "Lux - Light Mage",
    },
    durationMs,
    startedAtMs,
    finishedAtMs,
    reason: index % 4 === 3 ? "concede" : "victory",
    ratingDelta: ranked ? (win ? 16 : -16) : null,
  };
});

const FIRST = MATCHES[0]!;

const STATS_RESPONSE = {
  games: 16,
  wins: 11,
  losses: 5,
  winRate: 11 / 16,
  streak: { kind: "win", length: 2 },
  byMode: {
    casual: { games: 8, wins: 5, losses: 3, winRate: 5 / 8 },
    ranked: { games: 8, wins: 6, losses: 2, winRate: 6 / 8 },
  },
  ranked: {
    season: seasonFor(NOW),
    rating: 1350,
    peakRating: 1380,
    games: 8,
    wins: 6,
    losses: 2,
    rank: 2,
  },
  topDecks: [
    {
      deckSource: "saved",
      deckId: "33333333-3333-4333-8333-333333333333",
      deckName: "Annie Burn",
      legend: "Annie - Dark Child",
      champion: "Annie - Fiery",
      games: 8,
      wins: 6,
      losses: 2,
    },
    {
      deckSource: "starter",
      deckId: null,
      deckName: "Garen Starter",
      legend: "Garen - Commander",
      champion: "Garen - Might of Demacia",
      games: 5,
      wins: 3,
      losses: 2,
    },
    {
      deckSource: "custom",
      deckId: null,
      deckName: "Lux Midrange",
      legend: "Lux - Lady of Luminosity",
      champion: "Lux - Light Mage",
      games: 3,
      wins: 1,
      losses: 2,
    },
  ],
  // Campos fora do contrato: nunca podem aparecer no DOM.
  email: "player@riftbound.gg",
  accountId: "11111111-1111-4111-8111-111111111111",
};

const EMPTY_STATS_RESPONSE = {
  games: 0,
  wins: 0,
  losses: 0,
  winRate: null,
  streak: null,
  byMode: {
    casual: { games: 0, wins: 0, losses: 0, winRate: null },
    ranked: { games: 0, wins: 0, losses: 0, winRate: null },
  },
  ranked: null,
  topDecks: [],
  email: "player@riftbound.gg",
  accountId: "11111111-1111-4111-8111-111111111111",
};

function currentSeason(): string {
  return seasonFor(NOW);
}

function monthLabel(season: string): string {
  const [year, month] = season.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year!, month! - 1, 1)));
}

function apiItem(match: MockMatch) {
  return {
    matchId: match.matchId,
    mode: match.mode,
    result: match.result,
    opponent: { displayName: match.opponentName, legend: match.opponentDeck.legend },
    yourDeck: match.yourDeck,
    opponentDeck: { legend: match.opponentDeck.legend, champion: match.opponentDeck.champion },
    score: null,
    turns: null,
    durationMs: match.durationMs,
    startedAt: new Date(match.startedAtMs).toISOString(),
    finishedAt: new Date(match.finishedAtMs).toISOString(),
    reason: match.reason,
    ratingDelta: match.ratingDelta,
    season: seasonFor(match.finishedAtMs),
  };
}

function apiDetail(match: MockMatch) {
  const delta = match.ratingDelta;
  const ratings =
    match.mode === "ranked" && delta !== null
      ? {
          you: { before: 1350, after: 1350 + delta },
          opponent: { before: 1500, after: 1500 - delta },
        }
      : null;
  return {
    ...apiItem(match),
    ratings,
    details: null,
    opponentEmail: "rival@test.local",
    opponentAccountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    opponentDeckList: ["Incinerate", "Disintegrate"],
  };
}

interface MockState {
  readonly requests: URL[];
  holdStats: boolean;
  releaseStats: (() => void) | null;
  failStats: number;
  empty: boolean;
}

async function installYouApi(page: Page, state: MockState): Promise<void> {
  await page.route("**/api/me/**", async (route) => {
    const url = new URL(route.request().url());
    state.requests.push(url);
    if (url.pathname === "/api/me/stats") {
      if (state.holdStats) {
        await new Promise<void>((resolve) => {
          state.releaseStats = resolve;
        });
      }
      if (state.failStats > 0) {
        state.failStats -= 1;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({ error: "internal_error" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(state.empty ? EMPTY_STATS_RESPONSE : STATS_RESPONSE),
      });
      return;
    }
    if (url.pathname === "/api/me/matches") {
      const mode = url.searchParams.get("mode") ?? "all";
      const period = url.searchParams.get("period") ?? "all";
      const cursor = url.searchParams.get("cursor");
      const filtered = state.empty
        ? []
        : MATCHES.filter((match) => {
            if (mode !== "all" && match.mode !== mode) return false;
            if (period === "30d" && match.finishedAtMs < NOW - 30 * DAY_MS) return false;
            if (period === "season" && seasonFor(match.finishedAtMs) !== currentSeason()) {
              return false;
            }
            return true;
          });
      const offset = cursor === "cursor-page-2" ? PAGE_SIZE : 0;
      const items = filtered.slice(offset, offset + PAGE_SIZE).map(apiItem);
      const nextCursor = offset + PAGE_SIZE < filtered.length ? "cursor-page-2" : null;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ items, nextCursor }),
      });
      return;
    }
    if (url.pathname.startsWith("/api/me/matches/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/me/matches/".length));
      const match = MATCHES.find((candidate) => candidate.matchId === id);
      if (match === undefined) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({ error: "not_found", message: "Match not found." }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(apiDetail(match)),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
}

function newState(): MockState {
  return { requests: [], holdStats: false, releaseStats: null, failStats: 0, empty: false };
}

async function openYou(page: Page): Promise<void> {
  await page.goto("/you");
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you")).toBeVisible();
  await expect(page.getByTestId("you-summary")).toBeVisible();
}

function utcDateTime(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

async function contrastFailures(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const parse = (value: string): [number, number, number, number] => {
      const match = /rgba?\(([^)]+)\)/.exec(value);
      if (match === null) return [0, 0, 0, 1];
      const parts = match[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    };
    const composite = (
      fg: [number, number, number, number],
      bg: [number, number, number, number],
    ): [number, number, number, number] => {
      const alpha = fg[3];
      return [
        fg[0] * alpha + bg[0] * (1 - alpha),
        fg[1] * alpha + bg[1] * (1 - alpha),
        fg[2] * alpha + bg[2] * (1 - alpha),
        1,
      ];
    };
    const luminance = (color: [number, number, number, number]) => {
      const channel = (value: number) => {
        const normalized = value / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : Math.pow((normalized + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2]);
    };
    const root = document.querySelector<HTMLElement>(selector)!;
    const elements = [root, ...root.querySelectorAll<HTMLElement>("*")].filter((element) => {
      if (element.closest("svg")) return false;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (style.clipPath === "inset(50%)") return false;
      if ((element as HTMLButtonElement).disabled) return false;
      return [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim().length > 0,
      );
    });
    const failures: {
      tag: string;
      testId: string | null;
      text: string;
      contrast: number;
      min: number;
      color: string;
      background: string;
    }[] = [];
    for (const element of elements) {
      const style = getComputedStyle(element);
      const textColor = parse(style.color);
      const layers: [number, number, number, number][] = [];
      let node: HTMLElement | null = element;
      while (node !== null) {
        const layer = parse(getComputedStyle(node).backgroundColor);
        if (layer[3] > 0) layers.push(layer);
        node = node.parentElement;
      }
      let background: [number, number, number, number] = [255, 255, 255, 1];
      if (layers.length > 0) {
        let accumulated = layers[layers.length - 1]!;
        for (let index = layers.length - 2; index >= 0; index -= 1) {
          accumulated = composite(layers[index]!, accumulated);
        }
        background = accumulated;
      }
      const foreground = composite(textColor, background);
      const contrast =
        (Math.max(luminance(foreground), luminance(background)) + 0.05) /
        (Math.min(luminance(foreground), luminance(background)) + 0.05);
      const fontSize = Number.parseFloat(style.fontSize);
      const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const min = large ? 3 : 4.5;
      if (contrast + 0.01 < min) {
        failures.push({
          tag: element.tagName,
          testId: element.dataset.testid ?? null,
          text: (element.textContent ?? "").trim().slice(0, 40),
          contrast: Math.round(contrast * 100) / 100,
          min,
          color: style.color,
          background: `rgb(${background
            .slice(0, 3)
            .map((channel) => Math.round(channel))
            .join(",")})`,
        });
      }
    }
    return failures;
  }, rootSelector);
}

test("guests are redirected from /you and match details to login with next", async ({
  browser,
}) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("/you");
    await expect(guestPage).toHaveURL(/\/login\?next=%2Fyou$/);
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();
    expect(new URL(guestPage.url()).searchParams.get("next")).toBe("/you");

    await guestPage.goto(`/you/matches/${FIRST.matchId}`);
    await expect(guestPage).toHaveURL(
      new RegExp(`/login\\?next=%2Fyou%2Fmatches%2F${FIRST.matchId}$`),
    );
    expect(new URL(guestPage.url()).searchParams.get("next")).toBe(`/you/matches/${FIRST.matchId}`);
    await expect(guestPage.getByTestId("you")).toHaveCount(0);
    await expect(guestPage.getByTestId("you-match-page")).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test("signed-in /you shows loading, profile, summary, top decks, recent matches and no PII", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const state = newState();
  state.holdStats = true;
  await page.addInitScript(() => {
    (window as unknown as { __youCls?: number; __youResetCls?: () => void }).__youCls = 0;
    (window as unknown as { __youCls: number; __youResetCls?: () => void }).__youResetCls = () => {
      (window as unknown as { __youCls: number }).__youCls = 0;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (shift.hadRecentInput !== true) {
          (window as unknown as { __youCls: number }).__youCls += shift.value ?? 0;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await installYouApi(page, state);

  await page.goto("/you");
  await expect(page).toHaveURL(/\/you$/);
  const loading = page.getByTestId("you-loading");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("status")).toContainText("Loading your stats…");
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.evaluate(() =>
    (window as unknown as { __youResetCls?: () => void }).__youResetCls?.(),
  );
  state.holdStats = false;
  state.releaseStats?.();

  await expect(page.getByTestId("you-summary")).toBeVisible();
  await page.waitForTimeout(200);
  const cls = await page.evaluate(() => (window as unknown as { __youCls?: number }).__youCls ?? 0);
  expect(cls, "loading skeleton to loaded CLS").toBeLessThan(0.01);
  await expect(page.getByRole("heading", { level: 1, name: "You" })).toBeVisible();
  await expect(page.getByTestId("you-profile-name")).toHaveText(/\S+/);
  await expect(page.getByTestId("you-plan-badge")).toHaveText(/Free|Premium/);
  expect(await page.locator("main").count()).toBe(1);

  await expect(page.getByTestId("you-stat-games")).toContainText("16");
  await expect(page.getByTestId("you-stat-record")).toContainText("11–5");
  await expect(page.getByTestId("you-stat-record")).toContainText("69% win rate");
  await expect(page.getByTestId("you-stat-record")).toContainText("16 games");
  await expect(page.getByTestId("you-stat-streak")).toContainText("2-win streak");
  await expect(page.getByTestId("you-stat-ranked")).toContainText("1350");
  await expect(page.getByTestId("you-stat-ranked")).toContainText("Rank #2");
  await expect(page.getByTestId("you-stat-ranked")).toContainText("Peak 1380");
  await expect(page.getByTestId("you-ranked-tier")).toHaveText("Iron");
  await expect(page.getByTestId("you-ranked-rank")).toHaveAttribute("data-tier", "iron");
  await expect(
    page.getByTestId("you-ranked-progress").locator('[role="progressbar"]'),
  ).toHaveAttribute("aria-valuenow", "50");

  await expect(page.getByTestId("you-mode-table").locator("caption")).toContainText("games played");
  const modeHeaders = await page
    .getByTestId("you-mode-table")
    .locator("thead th")
    .evaluateAll((nodes) => nodes.map((node) => node.textContent));
  expect(modeHeaders).toEqual(["Mode", "Games", "W–L", "Win rate"]);
  await expect(page.getByTestId("you-mode-table").locator('tbody th[scope="row"]')).toHaveCount(3);
  await expect(page.locator('[data-testid="you-mode-row"][data-mode="all"]')).toContainText("11–5");
  await expect(page.locator('[data-testid="you-mode-row"][data-mode="casual"]')).toContainText(
    "5–3",
  );
  await expect(page.locator('[data-testid="you-mode-row"][data-mode="ranked"]')).toContainText(
    "6–2",
  );

  const tableVisible = await page.getByTestId("you-top-decks-table").isVisible();
  const deckRows = tableVisible
    ? page.locator('[data-testid="you-top-deck-row"]:visible')
    : page.locator('[data-testid="you-top-deck-card"]:visible');
  await expect(deckRows).toHaveCount(3);
  await expect(deckRows.nth(0)).toContainText("Annie Burn");
  await expect(deckRows.nth(0)).toContainText("Saved deck");
  await expect(deckRows.nth(0)).toContainText("6–2");
  await expect(deckRows.nth(2)).toContainText("Lux Midrange");
  await expect(deckRows.nth(2)).toContainText("Low sample");

  const matches = page.locator('[data-testid="you-match"]');
  await expect(matches).toHaveCount(20);
  const first = matches.nth(0);
  await expect(first).toHaveAttribute("data-mode", "ranked");
  await expect(first).toHaveAttribute("data-result", "win");
  await expect(first.getByTestId("you-match-result")).toContainText("Won");
  await expect(first.getByTestId("you-match-opponent")).toHaveText("vs Rival 1");
  await expect(first.getByTestId("you-match-mode")).toHaveText("Ranked");
  await expect(first.getByTestId("you-match-your-deck")).toContainText("Annie Burn");
  const opponentDeckText = await first.getByTestId("you-match-opponent-deck").innerText();
  await expect(first.getByTestId("you-match-opponent-deck")).toContainText(
    "Lux - Lady of Luminosity",
  );
  await expect(first.getByTestId("you-match-opponent-deck")).toContainText("Lux - Light Mage");
  expect(opponentDeckText).not.toContain("Lux Control");
  await expect(first.getByTestId("you-match-date")).toHaveText(utcDateTime(FIRST.finishedAtMs));
  await expect(first.getByTestId("you-match-duration")).toHaveText("2m 05s");
  await expect(first.getByTestId("you-match-reason")).toHaveText("Victory");
  await expect(first.getByTestId("you-match-rating-delta")).toHaveText("+16");
  await expect(first.getByTestId("you-match-link")).toHaveAttribute(
    "href",
    `/you/matches/${FIRST.matchId}`,
  );
  const casual = matches.nth(1);
  await expect(casual).toHaveAttribute("data-mode", "casual");
  await expect(casual.getByTestId("you-match-opponent")).toHaveText("vs Rival 2");
  await expect(casual.getByTestId("you-match-rating-delta")).toHaveCount(0);

  await expect(page.getByTestId("you-load-more")).toBeVisible();
  await expect(page.getByTestId("you-load-more")).toHaveText("Load more matches");
  await expect(page.getByTestId("you-matches-end")).toHaveCount(0);

  const text = await page.getByTestId("you").innerText();
  expect(text).not.toContain("player@riftbound.gg");
  expect(text).not.toContain("rival@test.local");
  expect(text).not.toContain("Incinerate");
  expect(text).not.toContain("33333333-3333-4333-8333-333333333333");
  expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  expect(state.requests.some((url) => url.pathname === "/api/me/stats")).toBe(true);
  expect(state.requests.some((url) => url.pathname === "/api/me/matches")).toBe(true);
});

test("shows Deleted player for an opponent account that no longer exists (#1310)", async ({
  page,
}) => {
  const deletedItem = {
    ...apiItem(FIRST),
    opponent: null,
    opponentDeck: { legend: "Garen - Commander", champion: "Garen - Might of Demacia" },
    score: null,
    turns: null,
  };
  await page.route("**/api/me/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/me/stats") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(STATS_RESPONSE),
      });
      return;
    }
    if (url.pathname === "/api/me/matches") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [deletedItem], nextCursor: null }),
      });
      return;
    }
    await route.continue();
  });
  await page.goto("/you");
  const match = page.getByTestId("you-match").first();
  await expect(match.getByTestId("you-match-opponent")).toHaveText("vs Deleted player");
  await expect(match.getByTestId("you-match-opponent-deck")).toContainText("Garen - Commander");
  await expect(match.getByTestId("you-match-opponent-deck")).not.toContainText("Lux Control");
});

test("/you stays sequential on the max:1 pool so both initial reads return 200 (#1113)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  let active = 0;
  let maxActive = 0;
  const arrivals: string[] = [];
  const responses: Array<{ path: string; status: number }> = [];

  await page.route("**/api/me/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/me/stats" && url.pathname !== "/api/me/matches") {
      await route.continue();
      return;
    }
    active += 1;
    maxActive = Math.max(maxActive, active);
    arrivals.push(url.pathname);
    // Proxy de atraso + pool max:1: uma leitura que sobrepõe outra na fila
    // estoura o deadline e devolve 500; sozinha, dentro do orçamento, devolve 200.
    const overlapped = active > 1;
    await new Promise((resolve) => setTimeout(resolve, 150));
    // Libera a vaga antes de entregar a resposta: a próxima leitura só pode
    // começar depois que o browser recebe esta, nunca durante o fulfill.
    active -= 1;
    const status = overlapped ? 500 : 200;
    responses.push({ path: url.pathname, status });
    const body = overlapped
      ? { error: "internal_error" }
      : url.pathname === "/api/me/stats"
        ? STATS_RESPONSE
        : {
            items: MATCHES.slice(0, PAGE_SIZE).map(apiItem),
            nextCursor: "cursor-page-2",
          };
    await route.fulfill({
      status,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(body),
    });
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto("/you");
    await expect(page.getByTestId("you-summary")).toBeVisible();
    await expect(page.getByTestId("you-error")).toHaveCount(0);
    await expect(page.locator('[data-testid="you-match"]')).toHaveCount(PAGE_SIZE);
    await expect.poll(() => active).toBe(0);
  }

  expect(maxActive).toBe(1);
  expect(responses.filter((entry) => entry.status !== 200)).toEqual([]);
  expect(responses).toHaveLength(6);
  expect(arrivals).toEqual([
    "/api/me/stats",
    "/api/me/matches",
    "/api/me/stats",
    "/api/me/matches",
    "/api/me/stats",
    "/api/me/matches",
  ]);
});

test("filters, cursor pagination, detail, 404 of another account and error retry work", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const state = newState();
  await installYouApi(page, state);
  await openYou(page);

  // Filters live in the URL and reset the cursor.
  await page.getByTestId("you-filter-mode-ranked").click();
  await expect(page).toHaveURL(/\/you\?mode=ranked$/);
  await expect(page.getByTestId("you-filter-mode-ranked")).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("you-filter-summary")).toContainText("Ranked");
  const ranked = page.locator('[data-testid="you-match"]');
  await expect(ranked).toHaveCount(12);
  await expect(ranked.first()).toHaveAttribute("data-mode", "ranked");
  expect(
    await ranked.evaluateAll((nodes) => nodes.every((node) => node.dataset.mode === "ranked")),
  ).toBe(true);

  await page.getByTestId("you-filter-period-30d").click();
  await expect(page).toHaveURL(/\/you\?mode=ranked&period=30d$/);
  await expect(page.getByTestId("you-filter-summary")).toContainText("Ranked · Last 30 days (UTC)");
  await expect(page.locator('[data-testid="you-match"]')).toHaveCount(8);
  expect(
    await page
      .locator('[data-testid="you-match"]')
      .evaluateAll((nodes) => nodes.every((node) => node.dataset.mode === "ranked")),
  ).toBe(true);
  await expect(page.getByTestId("you-filter-period-30d")).toHaveAttribute("aria-current", "true");

  await page.getByTestId("you-filter-mode-casual").click();
  await expect(page).toHaveURL(/\/you\?mode=casual&period=30d$/);
  await expect(page.locator('[data-testid="you-match"]')).toHaveCount(7);
  expect(
    await page
      .locator('[data-testid="you-match"]')
      .evaluateAll((nodes) => nodes.every((node) => node.dataset.mode === "casual")),
  ).toBe(true);
  const lastMatchRequest = [...state.requests]
    .reverse()
    .find((url) => url.pathname === "/api/me/matches");
  expect(lastMatchRequest?.searchParams.get("mode")).toBe("casual");
  expect(lastMatchRequest?.searchParams.get("period")).toBe("30d");
  expect(lastMatchRequest?.searchParams.get("limit")).toBe("20");
  expect(lastMatchRequest?.searchParams.get("cursor")).toBeNull();

  // Season filter + reset to all.
  await page.getByTestId("you-filter-period-season").click();
  await expect(page).toHaveURL(/\/you\?mode=casual&period=season$/);
  await expect(page.getByTestId("you-filter-period-season")).toContainText(
    monthLabel(currentSeason()),
  );
  await page.getByTestId("you-filter-mode-all").click();
  await expect(page).toHaveURL(/\/you\?period=season$/);
  await page.getByTestId("you-filter-period-all").click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you-filter-mode-all")).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("you-filter-period-all")).toHaveAttribute("aria-current", "true");

  // Cursor pagination appends the second page and stops.
  await expect(page.locator('[data-testid="you-match"]')).toHaveCount(20);
  await page.getByTestId("you-load-more").click();
  await expect(page.locator('[data-testid="you-match"]')).toHaveCount(24);
  const paginated = state.requests.find(
    (url) =>
      url.pathname === "/api/me/matches" && url.searchParams.get("cursor") === "cursor-page-2",
  );
  expect(paginated).toBeDefined();
  await expect(page.getByTestId("you-load-more")).toHaveCount(0);
  await expect(page.getByTestId("you-matches-end")).toHaveText("No more matches.");

  // Invalid filter URL shows a clear error and a reset link.
  await page.goto("/you?mode=bogus");
  await expect(page.getByTestId("you-invalid-filters")).toBeVisible();
  await expect(page.getByTestId("you-invalid-filters")).toContainText(
    "Mode must be All, Casual or Ranked.",
  );
  await page.getByTestId("you-invalid-reset").click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you-summary")).toBeVisible();

  // Repeated query params use the first value, matching the API's URLSearchParams.get (#1168).
  await page.goto("/you?mode=ranked&mode=casual&period=season&period=all");
  await expect(page.getByTestId("you-summary")).toBeVisible();
  await expect(page.getByTestId("you-filter-mode-ranked")).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("you-filter-period-season")).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByTestId("you-filter-summary")).toContainText(
    `Ranked · ${monthLabel(currentSeason())}`,
  );
  const duplicateRequest = [...state.requests]
    .reverse()
    .find((url) => url.pathname === "/api/me/matches");
  expect(duplicateRequest?.searchParams.get("mode")).toBe("ranked");
  expect(duplicateRequest?.searchParams.get("period")).toBe("season");

  await page.goto("/you?mode=bogus&mode=ranked");
  await expect(page.getByTestId("you-invalid-filters")).toBeVisible();
  await expect(page.getByTestId("you-invalid-filters")).toContainText(
    "Mode must be All, Casual or Ranked.",
  );
  await page.goto("/you");

  // Match detail from the list link.
  const firstLink = page.getByTestId("you-match-link").first();
  await expect(firstLink).toHaveAttribute("href", `/you/matches/${FIRST.matchId}`);
  await firstLink.click();
  await expect(page).toHaveURL(new RegExp(`/you/matches/${FIRST.matchId}$`));
  await expect(page.getByTestId("you-match-detail")).toHaveAttribute("data-state", "ready");
  await expect(page.getByRole("heading", { level: 1, name: "Match detail" })).toBeVisible();
  await expect(page.getByTestId("you-match-detail-result")).toContainText("Won");
  await expect(page.getByTestId("you-match-result-panel")).toContainText("Won vs Rival 1");
  await expect(page.getByTestId("you-match-detail-mode")).toHaveText("Ranked");
  await expect(page.getByTestId("you-match-detail-reason")).toHaveText("Victory");
  await expect(page.getByTestId("you-match-detail-duration")).toHaveText("2m 05s");
  await expect(page.getByTestId("you-match-detail-started")).toHaveText(
    utcDateTime(FIRST.startedAtMs),
  );
  await expect(page.getByTestId("you-match-detail-finished")).toHaveText(
    utcDateTime(FIRST.finishedAtMs),
  );
  await expect(page.getByTestId("you-match-detail-season")).toHaveText(
    seasonFor(FIRST.finishedAtMs),
  );
  await expect(page.getByTestId("you-match-detail-your-rating")).toHaveText("1350 → 1366");
  await expect(page.getByTestId("you-match-detail-your-delta")).toHaveText("+16");
  await expect(page.getByTestId("you-match-detail-opponent-rating")).toHaveText("1500 → 1484");
  await expect(page.getByTestId("you-match-detail-your-deck")).toContainText("Annie Burn");
  await expect(page.getByTestId("you-match-detail-your-deck")).toContainText("Saved deck");
  await expect(page.getByTestId("you-match-detail-opponent-deck")).toContainText(
    "Lux - Lady of Luminosity",
  );
  await expect(page.getByTestId("you-match-detail-opponent-deck")).not.toContainText("Lux Control");
  await expect(page.getByTestId("you-match-detail")).toContainText("Only deck summaries");
  await expect(page.getByTestId("you-match-back")).toHaveAttribute("href", "/you");
  const detailShot = await page.screenshot();
  await test.info().attach("you-match-detail-ready.png", {
    body: detailShot,
    contentType: "image/png",
  });
  expect(await contrastFailures(page, '[data-testid="you-match-detail"]')).toEqual([]);
  const detailText = await page.getByTestId("you-match-detail").innerText();
  expect(detailText).not.toContain("player@riftbound.gg");
  expect(detailText).not.toContain("rival@test.local");
  expect(detailText).not.toContain("Incinerate");
  expect(detailText).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

  // A match id from another account returns 404 and leaks nothing.
  await page.goto(`/you/matches/${FOREIGN_MATCH_ID}`);
  await expect(page.getByTestId("you-match-not-found")).toBeVisible();
  await expect(page.getByTestId("you-match-not-found")).toContainText("Match not found");
  const notFoundText = await page.getByTestId("you-match-detail").innerText();
  expect(notFoundText).not.toContain(FOREIGN_MATCH_ID);
  expect(notFoundText).not.toContain("Rival");
  await page.getByTestId("you-match-not-found-back").click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId("you-summary")).toBeVisible();

  // Error state + retry.
  state.failStats = 1;
  await page.goto("/you");
  const error = page.getByTestId("you-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toContainText("Couldn't load your stats");
  await expect(page.locator(".btn-primary")).toHaveCount(1);
  await page.getByTestId("you-retry").click();
  await expect(page.getByTestId("you-summary")).toBeVisible();
  await expect(page.getByTestId("you-error")).toHaveCount(0);
  const statsRequests = state.requests.filter((url) => url.pathname === "/api/me/stats");
  expect(statsRequests.length).toBeGreaterThanOrEqual(3);
});

test("empty state invites the first match with /play and /online CTAs", async ({
  page,
}, testInfo) => {
  const state = newState();
  state.empty = true;
  await installYouApi(page, state);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/you");
  await expect(page.getByTestId("you-empty")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Play your first match" }),
  ).toBeVisible();
  await expect(page.getByTestId("you-empty-play")).toHaveAttribute("href", "/play");
  await expect(page.getByTestId("you-empty-online")).toHaveAttribute("href", "/online");
  await expect(page.locator(".btn-primary")).toHaveCount(1);
  await expect(page.getByTestId("you-summary")).toHaveCount(0);
  await expect(page.getByTestId("you-match-list")).toHaveCount(0);
  expect(await contrastFailures(page, '[data-testid="you"]')).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/you");
  await expect(page.getByTestId("you-empty")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await contrastFailures(page, '[data-testid="you"]')).toEqual([]);
  if (testInfo.project.name === "desktop") {
    await testInfo.attach("you-empty-mobile.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
});

test("every /you filter link keeps a 44x44 touch target on desktop and mobile, dark and light", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const state = newState();
  await installYouApi(page, state);
  await openYou(page);
  const filterLinks = [
    "you-filter-mode-all",
    "you-filter-mode-casual",
    "you-filter-mode-ranked",
    "you-filter-period-all",
    "you-filter-period-30d",
    "you-filter-period-season",
  ];
  for (const theme of ["dark", "light"] as const) {
    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate((nextTheme) => {
        localStorage.setItem("riftbound.theme", nextTheme);
      }, theme);
      await openYou(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const testId of filterLinks) {
        const link = page.getByTestId(testId);
        await expect(link).toBeVisible();
        const box = await link.boundingBox();
        expect(box, `${theme} ${viewport.name} ${testId} box`).not.toBeNull();
        expect(
          box!.width,
          `${theme} ${viewport.name} ${testId} width ${box!.width}`,
        ).toBeGreaterThanOrEqual(44 - 0.5);
        expect(
          box!.height,
          `${theme} ${viewport.name} ${testId} height ${box!.height}`,
        ).toBeGreaterThanOrEqual(44 - 0.5);
      }
    }
  }
});

test("you and match detail fit 1440, 390, 360 and 844x390 dark/light with 44px targets, a11y and screenshots", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const state = newState();
  await installYouApi(page, state);
  await openYou(page);

  const viewports = [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 },
    { name: "small", width: 360, height: 740 },
    { name: "landscape", width: 844, height: 390 },
  ];

  for (const theme of ["dark", "light"] as const) {
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate((nextTheme) => {
        localStorage.setItem("riftbound.theme", nextTheme);
      }, theme);
      await page.goto("/you");
      await expect(page.getByTestId("you")).toBeVisible();
      await expect(page.getByTestId("you-summary")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

      const layout = await page.evaluate(() => {
        const epsilon = 1;
        const viewportWidth = document.documentElement.clientWidth;
        const overflow = document.documentElement.scrollWidth - viewportWidth;
        const root = document.querySelector<HTMLElement>('[data-testid="you"]')!;
        const isVisible = (element: Element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden"
          );
        };
        const boxes = [
          root,
          ...root.querySelectorAll<HTMLElement>("header, section, nav, table, ul, li"),
        ]
          .filter(isVisible)
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName,
              testId: element.dataset.testid ?? null,
              left: rect.left,
              right: rect.right,
            };
          });
        const clipped = [
          ...root.querySelectorAll<HTMLElement>("h1, h2, h3, p, button, a, label, dt, dd"),
        ]
          .filter(
            (element) => isVisible(element) && element.scrollWidth > element.clientWidth + epsilon,
          )
          .map((element) => `${element.tagName}:${element.textContent?.slice(0, 40)}`);
        const smallTargets = [...root.querySelectorAll<HTMLElement>("a, button")]
          .filter(isVisible)
          .map((element) => ({
            text: (element.textContent ?? "").trim().slice(0, 40),
            testId: element.dataset.testid ?? null,
            height: element.getBoundingClientRect().height,
            width: element.getBoundingClientRect().width,
          }))
          .filter((target) => target.height < 44 - 0.5 || target.width < 44 - 0.5);
        const h1 = [...document.querySelectorAll("h1")].map((element) => element.textContent);
        const mainCount = document.querySelectorAll("main").length;
        const filterNav = document.querySelector('nav[aria-label="Match filters"]');
        const activeFilters = document.querySelectorAll(
          '[data-testid^="you-filter-"][aria-current="true"]',
        ).length;
        const modeTable = document.querySelector('[data-testid="you-mode-table"]');
        const caption = modeTable?.querySelector("caption")?.textContent ?? "";
        const scopedHeaders = modeTable
          ? [...modeTable.querySelectorAll("th")].every(
              (th) => th.getAttribute("scope") === "col" || th.getAttribute("scope") === "row",
            )
          : false;
        const colors = {
          bg: getComputedStyle(document.body).backgroundColor,
          text: getComputedStyle(document.querySelector("h1")!).color,
        };
        return {
          overflow,
          boxes: boxes.filter((box) => box.right > viewportWidth + epsilon || box.left < -epsilon),
          clipped,
          smallTargets,
          h1,
          mainCount,
          filterNav: filterNav !== null,
          activeFilters,
          caption,
          scopedHeaders,
          colors,
        };
      });

      expect(layout.overflow, `${theme} ${viewport.name} horizontal overflow`).toBeLessThanOrEqual(
        0,
      );
      expect(layout.boxes, `${theme} ${viewport.name} boxes outside viewport`).toEqual([]);
      expect(layout.clipped, `${theme} ${viewport.name} clipped text`).toEqual([]);
      expect(layout.smallTargets, `${theme} ${viewport.name} targets under 44px`).toEqual([]);
      expect(layout.h1).toEqual(["You"]);
      expect(layout.mainCount).toBe(1);
      expect(layout.filterNav).toBe(true);
      expect(layout.activeFilters).toBe(2);
      expect(layout.caption).toContain("UTC");
      expect(layout.scopedHeaders).toBe(true);
      expect(layout.colors.bg.length).toBeGreaterThan(0);
      expect(layout.colors.text.length).toBeGreaterThan(0);
      const contrast = await contrastFailures(page, '[data-testid="you"]');
      expect(contrast, `${theme} ${viewport.name} AA contrast`).toEqual([]);
      if (theme === "dark" && viewport.name === "desktop") {
        const snapshot = await page.getByTestId("you").ariaSnapshot();
        expect(snapshot).toContain('heading "You" [level=1]');
        expect(snapshot).toContain('heading "Summary" [level=2]');
        expect(snapshot).toContain('heading "Top decks" [level=2]');
        expect(snapshot).toContain('heading "Recent matches" [level=2]');
        expect(snapshot).toContain('navigation "Match filters"');
        expect(snapshot).toContain("table");
      }

      if (
        (viewport.name === "desktop" || viewport.name === "mobile") &&
        testInfo.project.name === "desktop"
      ) {
        await testInfo.attach(`you-${theme}-${viewport.name}.png`, {
          body: await page.screenshot(),
          contentType: "image/png",
        });
      }
    }
  }

  // Keyboard: filter links are reachable and activate with Enter.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/you");
  await expect(page.getByTestId("you-summary")).toBeVisible();
  const rankedFilter = page.getByTestId("you-filter-mode-ranked");
  await rankedFilter.focus();
  await expect(rankedFilter).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/you\?mode=ranked$/);
  await expect(page.getByTestId("you-summary")).toBeVisible();

  // Match detail 404 fits the phone viewport too.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/you/matches/${FOREIGN_MATCH_ID}`);
  await expect(page.getByTestId("you-match-not-found")).toBeVisible();
  const notFoundLayout = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const root = document.querySelector<HTMLElement>('[data-testid="you-match-detail"]')!;
    const boxes = [root, ...root.querySelectorAll<HTMLElement>("section, a")]
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .filter((rect) => rect.right > document.documentElement.clientWidth + 1 || rect.left < -1);
    return { overflow, outOfViewport: boxes.length };
  });
  expect(notFoundLayout.overflow).toBeLessThanOrEqual(0);
  expect(notFoundLayout.outOfViewport).toBe(0);
});
