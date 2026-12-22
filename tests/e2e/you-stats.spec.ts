/**
 * E2E de `/you` e `/you/matches/[id]` (#1101, #1311): o Cartão do jogador com
 * sessão real (mock Supabase) e `/api/me/*` simulado, para todos os estados do
 * protótipo, o layout em seis tamanhos nos dois temas e as screenshots do
 * aceite (`YOU_SHOTS_DIR=<pasta>`). A prova sem simulação, numa partida Ranked
 * de verdade, está em `tests/e2e/online/you-ranked-1311.spec.ts`.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  ANNIE_SLUG,
  LONG_NAME,
  mockYou,
  PAST_SEASON,
  SEASON,
  statsOf,
  TEEMO_SLUG,
  WORLDS,
  type World,
  type YouApi,
} from "./support/you-fixtures";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;
const DESKTOP = VIEWPORTS[0];
const PHONE = VIEWPORTS[3];
const THEMES = ["dark", "light"] as const;
const FOREIGN_MATCH_ID = "99999999-9999-4999-8999-999999999999";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const monthLabel = (season: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${season}-01T00:00:00Z`),
  );

const screen = (page: Page) => page.getByTestId("you");
const card = (page: Page) => page.getByTestId("you-card");
const rows = (page: Page) => page.getByTestId("you-match");
const toggle = (row: Locator) => row.locator("button[aria-expanded]");
const mode = (page: Page, name: "All" | "Ranked" | "Casual") =>
  page.getByRole("group", { name: "Mode" }).getByRole("button", { name });
const seasonSelect = (page: Page) => page.getByRole("combobox", { name: "Season" });
const legendRow = (page: Page, name: string) =>
  page.getByTestId("you-legend").filter({ hasText: name });

async function openYou(page: Page, path = "/you", state = "ready"): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(screen(page)).toHaveAttribute("data-state", state);
}

async function setTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((value) => localStorage.setItem("riftbound.theme", value), theme);
}

/** 204 mantém a página: o redirecionamento automático (#1169) não a troca no teste. */
const stayOnExpired = (page: Page) =>
  page.route("**/login**", (route) => route.fulfill({ status: 204 }));

/** Rolagem horizontal, alvos de 44px e contraste AA do que está na tela. */
async function audit(page: Page, testId = "you") {
  return page.evaluate((id) => {
    const root = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    type Color = readonly [number, number, number, number];
    const rgba = (color: string): Color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: Color, bottom: Color): Color => [
      top[0] * top[3] + bottom[0] * (1 - top[3]),
      top[1] * top[3] + bottom[1] * (1 - top[3]),
      top[2] * top[3] + bottom[2] * (1 - top[3]),
      1,
    ];
    const background = (element: Element): Color => {
      const layers: Color[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const color = rgba(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      return layers.reverse().reduce((base, layer) => over(layer, base), [255, 255, 255, 1]);
    };
    const luminance = (color: Color) => {
      const [r, g, b] = [color[0], color[1], color[2]].map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.visibility !== "hidden" &&
        style.clipPath !== "inset(50%)"
      );
    };

    const contrast: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || element.tagName === "OPTION" || !visible(element)) continue;
      if (element.closest("button:disabled, svg")) continue;
      const style = getComputedStyle(element);
      const behind = background(element);
      const front = over(rgba(style.color), behind);
      const [light, dark] = [luminance(front), luminance(behind)].sort((a, b) => b - a);
      const ratio = (light! + 0.05) / (dark! + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) contrast.push(`${text.slice(0, 30)} ${ratio.toFixed(2)}`);
    }

    const targets = [...root.querySelectorAll("a[href], button, select")]
      .filter(visible)
      .map((element) => ({
        name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30),
        width: Math.round(element.getBoundingClientRect().width),
        height: Math.round(element.getBoundingClientRect().height),
      }))
      .filter((target) => target.height < 44 || target.width < 44);

    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      contrast,
      targets,
      // Só um botão dourado por tela.
      gold: [...root.querySelectorAll(".btn-primary")].filter(visible).length,
    };
  }, testId);
}

async function expectSound(page: Page, where: string, testId = "you"): Promise<void> {
  const found = await audit(page, testId);
  expect(found.overflow, `${where} horizontal scroll`).toBeLessThanOrEqual(0);
  expect(found.targets, `${where} targets`).toEqual([]);
  expect(found.contrast, `${where} contrast`).toEqual([]);
  expect(found.gold, `${where} gold buttons`).toBeLessThanOrEqual(1);
}

/** Pares de textos do gráfico que se tocam, e textos fora do desenho. */
async function chartCollisions(page: Page): Promise<string[]> {
  return page.getByTestId("you-chart").evaluate((panel) => {
    const svg = panel.querySelector("svg")!;
    const frame = svg.getBoundingClientRect();
    const labels = [...svg.querySelectorAll("text")].map((node) => ({
      text: node.textContent ?? "",
      box: node.getBoundingClientRect(),
    }));
    const found: string[] = [];
    labels.forEach((label, index) => {
      if (label.box.left < frame.left - 1 || label.box.right > frame.right + 1) {
        found.push(`${label.text} leaves the chart`);
      }
      for (const other of labels.slice(index + 1)) {
        const x =
          Math.min(label.box.right, other.box.right) - Math.max(label.box.left, other.box.left);
        const y =
          Math.min(label.box.bottom, other.box.bottom) - Math.max(label.box.top, other.box.top);
        // A caixa do texto tem folga de linha: até 2px não encosta os glifos.
        if (x > 0 && y > 2) found.push(`${label.text} touches ${other.text} by ${y.toFixed(1)}px`);
      }
    });
    return found;
  });
}

test("guests are redirected from /you and match details to login with next", async ({
  browser,
}) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const page = await guest.newPage();
    await page.goto("/you");
    await expect(page).toHaveURL(/\/login\?next=%2Fyou$/);
    await page.goto(`/you/matches/${FOREIGN_MATCH_ID}`);
    await expect(page).toHaveURL(
      new RegExp(`/login\\?next=%2Fyou%2Fmatches%2F${FOREIGN_MATCH_ID}$`),
    );
    await expect(page.getByTestId("you")).toHaveCount(0);
    await expect(page.getByTestId("you-match-page")).toHaveCount(0);
    expect((await page.request.get("/api/me/stats")).status()).toBe(401);
  } finally {
    await guest.close();
  }
});

test("draws a skeleton as tall as the card, then the whole profile without PII", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const target = window as unknown as { cls: number };
    target.cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) target.cls += shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const api = await mockYou(page);
  const release = api.hold("stats");
  await page.goto("/you");

  await expect(page.getByRole("status", { name: "Loading your profile" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const before = await page.getByTestId("you-card-skeleton").boundingBox();
  await page.evaluate(() => ((window as unknown as { cls: number }).cls = 0));
  release();
  await expect(screen(page)).toHaveAttribute("data-state", "ready");
  const after = await card(page).boundingBox();
  expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBeLessThan(0.01);

  await expect(page.getByRole("heading", { level: 1, name: "You" })).toBeVisible();
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.getByTestId("you-profile-name")).toHaveText("Player One");
  await expect(page.getByTestId("you-subtitle")).toContainText(
    `${monthLabel(SEASON)} · 50 matches · season ends in`,
  );
  await expect(page.getByTestId("you-position-link")).toContainText("#34");
  await expect(page.getByTestId("you-position-link")).toHaveAttribute("href", "/leaderboard");
  for (const stat of ["record", "winrate", "peak", "matches", "streak"]) {
    const found = await page.getByTestId(`you-stat-${stat}`).count();
    expect(found, stat).toBe(stat === "matches" ? 0 : 1);
  }
  await expect(page.getByTestId("you-stat-winrate")).toContainText("%");
  await expect(page.getByTestId("you-last10")).toHaveAttribute("aria-label", /^Last 10, oldest/);
  await expect(page.getByRole("img", { name: /^Ranked points from 1,500 to / })).toBeVisible();
  await expect(page.getByTestId("you-legend")).toHaveCount(3);
  await expect(rows(page)).toHaveCount(12);
  await expect(page.getByTestId("you-show-more")).toContainText("Show 12 more");
  await expect(rows(page).nth(1)).toContainText("Deleted player");
  await expect(rows(page).nth(2).getByTestId("you-match-score")).toHaveText("–");

  // O que a tela nova não tem mais.
  const text = await screen(page).innerText();
  for (const gone of ["Summary", "Top decks", "UTC", "Free", "Premium"]) {
    expect(text).not.toContain(gone);
  }
  expect(text).not.toContain("player@riftbound.gg");
  expect(text).not.toMatch(UUID);
  // No desktop os atalhos ficam na barra lateral.
  await expect(page.getByTestId("you-leaderboard-link")).toBeHidden();

  await page.setViewportSize(PHONE);
  await expect(page.getByTestId("you-leaderboard-link")).toHaveAttribute("href", "/leaderboard");
  await expect(page.getByTestId("you-stats-link")).toHaveAttribute("href", "/stats");
  await page.getByTestId("you-leaderboard-link").click();
  await expect(page).toHaveURL(/\/leaderboard$/);
});

test("reads stats and then matches, never both at once (#1113)", async ({ page }) => {
  const api = await mockYou(page);
  let active = 0;
  let maxActive = 0;
  await page.route("**/api/me/**", async (route) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 150));
    // Libera a vaga antes de entregar: a próxima só começa depois desta.
    active -= 1;
    await route.fallback();
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await openYou(page);
    await expect(rows(page)).toHaveCount(12);
  }
  expect(maxActive).toBe(1);
  expect(api.requests.map((request) => request.split("?")[0])).toEqual(
    Array.from({ length: 3 }, () => ["/api/me/stats", "/api/me/matches"]).flat(),
  );
});

test("keeps one filter for the whole screen in the URL", async ({ page }) => {
  const api = await mockYou(page);
  await openYou(page);

  await mode(page, "Ranked").click();
  await expect(page).toHaveURL(/\/you\?mode=ranked$/);
  await expect(mode(page, "Ranked")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("you-subtitle")).toContainText("40 Ranked matches");
  await expect(page.locator('[data-testid="you-match"][data-mode="casual"]')).toHaveCount(0);
  expect(api.requests).toContain(`/api/me/stats?mode=ranked&season=${SEASON}`);

  await seasonSelect(page).selectOption("all");
  await expect(page).toHaveURL(/\/you\?mode=ranked&season=all$/);
  await expect(page.getByTestId("you-subtitle")).toContainText("All time · 64 Ranked matches");
  await seasonSelect(page).selectOption(PAST_SEASON);
  await expect(page).toHaveURL(new RegExp(`\\?mode=ranked&season=${PAST_SEASON}$`));
  await expect(page.getByTestId("you-position-link")).toHaveAttribute(
    "href",
    `/leaderboard?season=${PAST_SEASON}`,
  );
  await expect(card(page)).toContainText("Final position");

  await mode(page, "All").click();
  await expect(mode(page, "All")).toHaveAttribute("aria-pressed", "true");
  await seasonSelect(page).selectOption(SEASON);
  await expect(page).toHaveURL(/\/you$/);

  // A Legend filtra só as partidas; clicar de novo solta.
  await legendRow(page, "Teemo").click();
  await expect(page).toHaveURL(new RegExp(`\\?legend=${TEEMO_SLUG}$`));
  await expect(legendRow(page, "Teemo")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Stop filtering by Teemo" })).toBeVisible();
  await expect(rows(page).first()).toContainText("Teemo vs");
  await expect(page.getByTestId("you-subtitle")).toContainText("50 matches");
  await page.getByRole("button", { name: "Stop filtering by Teemo" }).click();
  await expect(page).toHaveURL(/\/you$/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`\\?legend=${TEEMO_SLUG}$`));
  await expect(legendRow(page, "Teemo")).toHaveAttribute("aria-pressed", "true");

  // Parâmetro repetido vale o primeiro, como na API (#1168).
  await openYou(page, "/you?mode=ranked&mode=casual");
  await expect(mode(page, "Ranked")).toHaveAttribute("aria-pressed", "true");

  await openYou(page, "/you?mode=bogus&mode=ranked", "invalid");
  await expect(page.getByTestId("you-invalid-filters")).toContainText(
    "Mode must be All, Casual or Ranked.",
  );
  await page.getByRole("button", { name: "Show all matches" }).click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(screen(page)).toHaveAttribute("data-state", "ready");
});

test("dims the screen while the next filter loads", async ({ page }) => {
  const api = await mockYou(page);
  await openYou(page);
  const release = api.hold("stats");
  await mode(page, "Ranked").click();
  await expect(page.getByTestId("you-content")).toHaveAttribute("aria-busy", "true");
  await expect(card(page)).toBeVisible();
  release();
  await expect(page.getByTestId("you-content")).not.toHaveAttribute("aria-busy", "true");
});

test("loads 12 more, says when it fails and tries again", async ({ page }) => {
  const api = await mockYou(page);
  await openYou(page);
  api.more = 500;
  await page.getByRole("button", { name: "Show 12 more" }).click();
  await expect(page.getByTestId("you-more-error")).toHaveText("Couldn’t load more matches.");
  await expect(rows(page)).toHaveCount(12);
  api.more = "ok";
  const release = api.hold("more");
  await page.getByTestId("you-show-more").getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("you-show-more").getByRole("button")).toHaveText("Loading");
  release();
  await expect(rows(page)).toHaveCount(24);
  await page.getByRole("button", { name: "Show 12 more" }).click();
  await expect(rows(page)).toHaveCount(36);
  await page.getByRole("button", { name: "Show 12 more" }).click();
  await expect(rows(page)).toHaveCount(48);
  await page.getByRole("button", { name: "Show 2 more" }).click();
  await expect(rows(page)).toHaveCount(50);
  await expect(page.getByTestId("you-show-more")).toHaveCount(0);
});

test("opens one match at a time in place, with the hand and the card zoom", async ({ page }) => {
  const api = await mockYou(page);
  await openYou(page);
  const release = api.hold("detail");
  const first = rows(page).nth(0);
  await toggle(first).click();
  await expect(first.getByRole("status", { name: "Loading the match" })).toBeVisible();
  release();
  const panel = page.getByTestId("you-match-panel");
  await expect(panel).toHaveAttribute("data-state", "ready");
  await expect(panel).toContainText("Opening hand");
  await expect(panel).toContainText("after replacing 1 card");
  await expect(panel).toContainText("You went second");
  await expect(panel).toContainText("Zaun Warrens, Ruined Monastery");
  await expect(panel.getByRole("link", { name: /Annie|Jinx|Mushroom/ })).toHaveAttribute(
    "href",
    "/decks",
  );
  await expect(page.getByRole("button", { name: /replay/i })).toHaveCount(0);

  await panel.getByRole("button", { name: "Tideturner, see card" }).click();
  await expect(page.getByRole("dialog", { name: /Tideturner/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Partida antiga: sem placar nem mão, nada inventado.
  await toggle(rows(page).nth(2)).click();
  await expect(panel).toHaveCount(1);
  await expect(toggle(first)).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toContainText("Played before we started saving scores, turns and hands.");
  await expect(panel).not.toContainText("Opening hand");

  await toggle(rows(page).nth(3)).click();
  await expect(panel).toContainText("(deleted)");
  await expect(panel.getByRole("link")).toHaveCount(0);

  api.detail = 500;
  await toggle(rows(page).nth(4)).click();
  await expect(panel).toContainText("Couldn’t load this match.");
  api.detail = "ok";
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel).toHaveAttribute("data-state", "ready");
  await toggle(rows(page).nth(4)).click();
  await expect(panel).toHaveCount(0);
});

test("opens a match from a direct link and answers the same for a foreign one", async ({
  page,
}) => {
  const api = await mockYou(page);
  const match = api.world.matches[0]!;
  await page.goto(`/you/matches/${match.matchId}`);
  const detail = page.getByTestId("you-match-detail");
  await expect(detail).toHaveAttribute("data-state", "ready");
  await expect(page.getByTestId("you-match-panel")).toContainText("Opening hand");
  await expect(rows(page)).toHaveCount(1);
  await expect(toggle(rows(page))).toHaveCount(0);
  await expectSound(page, "detail", "you-match-detail");
  expect(await detail.innerText()).not.toMatch(UUID);
  await page.getByRole("link", { name: "All your matches" }).click();
  await expect(page).toHaveURL(/\/you$/);

  await page.goto(`/you/matches/${FOREIGN_MATCH_ID}`);
  await expect(page.getByTestId("you-match-not-found")).toContainText("Match not found");
  await expect(detail).not.toContainText(FOREIGN_MATCH_ID);
  await page.getByRole("link", { name: "See your matches" }).click();
  await expect(page).toHaveURL(/\/you$/);

  api.detail = 500;
  await page.goto(`/you/matches/${match.matchId}`);
  await expect(page.getByTestId("you-match-error")).toContainText("Couldn’t load this match.");
  api.detail = "ok";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(detail).toHaveAttribute("data-state", "ready");

  api.detail = 401;
  await stayOnExpired(page);
  await page.goto(`/you/matches/${match.matchId}`);
  await expect(page.getByTestId("you-session-expired")).toContainText("Your session expired");
  await expect(page.getByTestId("you-sign-in")).toHaveAttribute(
    "href",
    `/login?next=${encodeURIComponent(`/you/matches/${match.matchId}`)}`,
  );
});

test("invites the first match to someone who never played", async ({ page }) => {
  await mockYou(page, WORLDS.never());
  await openYou(page, "/you", "new");
  await expect(card(page)).toContainText("Play online");
  await expect(card(page).getByRole("link", { name: "Play online" })).toHaveAttribute(
    "href",
    "/online",
  );
  await expect(card(page).getByRole("link", { name: "Play vs Bot" })).toHaveAttribute(
    "href",
    "/practice?vs=bot",
  );
  await expect(page.getByRole("group", { name: "Mode" })).toHaveCount(0);
  await expect(page.getByTestId("you-matches")).toHaveCount(0);
  await expectSound(page, "never played");
});

test("follows the rules of casual, new season, few matches, top and empty filter", async ({
  page,
}) => {
  const api = await mockYou(page);
  await openYou(page, "/you?mode=casual");
  await expect(page.getByTestId("you-chart")).toHaveCount(0);
  await expect(page.getByTestId("you-stat-peak")).toHaveCount(0);
  await expect(page.getByTestId("you-stat-matches")).toBeVisible();
  await expect(page.getByTestId("you-position-link")).toContainText("#34");

  api.world = WORLDS.casual();
  await openYou(page);
  await expect(card(page)).toContainText("No rank yet");
  await expect(card(page).getByRole("link", { name: "Play Ranked" })).toHaveAttribute(
    "href",
    "/online?mode=ranked",
  );
  await expectSound(page, "casual only");

  api.world = WORLDS.fresh();
  await openYou(page);
  await expect(card(page)).toContainText("No rank this season yet");
  await expect(card(page)).toContainText("at #58");
  await expect(card(page)).toContainText(monthLabel(PAST_SEASON));
  await expect(page.getByTestId("you-matches")).toContainText("The season just started");
  await page.getByRole("button", { name: `See ${monthLabel(PAST_SEASON)}` }).click();
  await expect(page).toHaveURL(new RegExp(`\\?season=${PAST_SEASON}$`));
  await expect(rows(page).first()).toBeVisible();

  api.world = WORLDS.few();
  await openYou(page);
  await expect(page.getByTestId("you-stat-winrate")).toContainText("after 10 matches");
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByTestId("you-show-more")).toHaveCount(0);

  api.world = WORLDS.top();
  await openYou(page);
  await expect(page.getByTestId("you-position-link")).toContainText("#1");
  await expect(page.getByTestId("you-rank")).toContainText("Top rank");

  api.world = WORLDS.few();
  await openYou(page, `/you?mode=casual&legend=${ANNIE_SLUG}`);
  await expect(page.getByTestId("you-matches")).toContainText(
    `No Annie Casual matches in ${monthLabel(SEASON)}.`,
  );
  await page.getByRole("button", { name: "Show all matches" }).click();
  await expect(page).toHaveURL(/\/you$/);
});

test("fails numbers and matches apart, and the whole screen when both fail", async ({ page }) => {
  const api = await mockYou(page);
  api.stats = 500;
  await openYou(page);
  await expect(card(page)).toContainText("Your rank and record didn’t load.");
  await expect(rows(page).first()).toBeVisible();
  api.stats = "ok";
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("you-position-link")).toBeVisible();

  api.matches = 500;
  await openYou(page);
  await expect(page.getByTestId("you-matches")).toContainText("Couldn’t load your matches");
  await expect(page.getByTestId("you-position-link")).toBeVisible();
  api.matches = "ok";
  await page.getByTestId("you-matches").getByRole("button", { name: "Try again" }).click();
  await expect(rows(page).first()).toBeVisible();

  api.stats = 500;
  api.matches = 500;
  await openYou(page, "/you", "error");
  const failed = page.getByTestId("you-error");
  await expect(failed).toHaveAttribute("role", "alert");
  await expect(failed).toContainText("Couldn’t load your profile");
  await expect(screen(page)).not.toContainText("internal_error");
  await expectSound(page, "error");
  api.stats = "ok";
  api.matches = "ok";
  await page.getByTestId("you-retry").click();
  await expect(screen(page)).toHaveAttribute("data-state", "ready");
});

test("keeps the numbers when the connection drops and catches up on return", async ({
  page,
  context,
}) => {
  const api: YouApi = await mockYou(page);
  await openYou(page);
  await context.setOffline(true);
  await expect(page.getByTestId("you-offline-note")).toContainText(
    "You’re offline. These are your numbers from",
  );
  await expect(rows(page)).toHaveCount(12);
  await context.setOffline(false);
  await expect(page.getByTestId("you-offline-note")).toHaveCount(0);

  // Voltar à aba atualiza por baixo, sem esqueleto.
  api.world = WORLDS.few();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("you-position-link")).toContainText("#4");
  await expect(page.getByTestId("you-loading")).toHaveCount(0);
});

test("says it is offline when nothing loaded", async ({ page }) => {
  await mockYou(page);
  await page.addInitScript(() => {
    Object.defineProperty(window.navigator, "onLine", { get: () => false });
  });
  await page.route("**/api/me/**", (route) => route.abort("internetdisconnected"));
  await openYou(page, "/you", "offline");
  await expect(page.getByTestId("you-offline")).toContainText(
    "Your rank and matches need internet. You can still play against the bot.",
  );
  await expectSound(page, "offline");
});

test("asks to sign in again when the session expired", async ({ page }) => {
  const api = await mockYou(page);
  api.stats = 401;
  await stayOnExpired(page);
  await openYou(page, "/you?mode=ranked", "expired");
  await expect(page.getByTestId("you-session-expired")).toContainText(
    "Sign in again and you’ll come back here.",
  );
  await expect(page.getByTestId("you-sign-in")).toHaveAttribute(
    "href",
    `/login?next=${encodeURIComponent("/you?mode=ranked")}`,
  );
  await expectSound(page, "expired");
});

const WIDE_WORLDS: readonly (readonly [string, () => World])[] = [
  ["full", WORLDS.full],
  ["top", WORLDS.top],
];

test("fits six sizes in both themes: 44px targets, AA and chart labels apart", async ({ page }) => {
  test.setTimeout(300_000);
  const api = await mockYou(page);
  await openYou(page);
  for (const theme of THEMES) {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await setTheme(page, theme);
      for (const [name, world] of WIDE_WORLDS) {
        const where = `${theme} ${viewport.width}x${viewport.height} ${name}`;
        api.world = world();
        await openYou(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await expectSound(page, where);
        expect(await chartCollisions(page), `${where} chart`).toEqual([]);
        // Nome comprido: cortado com reticências, dentro da tela.
        const long = page.locator(`b[title="${LONG_NAME}"]`).first();
        await expect(long).toHaveCSS("text-overflow", "ellipsis");
        const box = await long.boundingBox();
        expect(box!.x + box!.width, where).toBeLessThanOrEqual(viewport.width);
      }
      await toggle(rows(page).first()).click();
      await expect(page.getByTestId("you-match-panel")).toHaveAttribute("data-state", "ready");
      await expectSound(page, `${theme} ${viewport.width}x${viewport.height} open row`);

      // Carregando e pronto ocupam o mesmo lugar.
      const release = api.hold("stats");
      await page.reload();
      await expect(page.getByTestId("you-loading")).toBeVisible();
      const skeleton = await page.getByTestId("you-card-skeleton").boundingBox();
      release();
      await expect(screen(page)).toHaveAttribute("data-state", "ready");
      const loaded = await card(page).boundingBox();
      expect(
        Math.abs(loaded!.height - skeleton!.height),
        `${theme} ${viewport.width}x${viewport.height} jump`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

/** As larguras em que a coluna do rank muda de tamanho. */
const RANK_WIDTHS = [360, 390, 768, 844, 980, 1024, 1239, 1440] as const;
/** Posição e pontos; o nome do rank sai dos pontos. */
const RANKS = [
  { label: "#34 Gold", position: 34, points: 1_650 },
  { label: "#34 Platinum", position: 34, points: 1_735 },
  { label: "#1,234 Platinum", position: 1_234, points: 1_735 },
  { label: "#1,234 Diamond", position: 1_234, points: 1_999 },
] as const;

/** Onde o texto do rank e o dos pontos realmente caem, mesmo vazando da própria caixa. */
async function rankBoxes(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const textBox = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const card = find("you-card");
    const column = find("you-profile");
    const link = find("you-position-link");
    const emblem = find("you-rank").querySelector("svg, img")!.getBoundingClientRect();
    const position = textBox(link);
    const points = textBox(find("you-points"));
    const apart = (a: DOMRect, b: DOMRect) =>
      Math.round(
        Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom) * 100,
      ) / 100;
    const inside = (box: DOMRect, frame: DOMRect) =>
      box.left >= frame.left - 0.5 &&
      box.right <= frame.right + 0.5 &&
      box.top >= frame.top - 0.5 &&
      box.bottom <= frame.bottom + 0.5;

    const outside: string[] = [];
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const box = textBox(node);
      if (box.width > 0 && !inside(box, card.getBoundingClientRect())) {
        outside.push(node.textContent ?? "");
      }
    }
    const frame = column.getBoundingClientRect();
    for (const [name, box] of Object.entries({ emblem, position, points })) {
      if (!inside(box, frame)) outside.push(`${name} leaves its column`);
    }
    const cut = [...find("you-rank").querySelectorAll<HTMLElement>("*"), find("you-rank")].filter(
      (element) => getComputedStyle(element).textOverflow === "ellipsis",
    ).length;
    return {
      height: card.getBoundingClientRect().height,
      text: link.textContent,
      gap: apart(position, points),
      emblemGap: apart(emblem, position),
      // Numa linha só, "#34" e o nome do rank dividem a mesma altura.
      oneLine: position.height < parseFloat(getComputedStyle(link).lineHeight) * 1.5,
      outside,
      cut,
    };
  });
}

test("never lets the rank touch the points, up to #1,234 Diamond", async ({ page }) => {
  test.setTimeout(120_000);
  await mockYou(page);
  let shown: (typeof RANKS)[number] = RANKS[0];
  await page.route("**/api/me/stats**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const stats = statsOf(WORLDS.full(), query.get("mode") ?? "all", query.get("season") ?? SEASON);
    const { position, points } = shown;
    return route.fulfill({
      json: { ...stats, ranked: { ...stats.ranked!, position, points, peak: points } },
    });
  });

  const heights = new Map<number, number>();
  for (const rank of RANKS) {
    shown = rank;
    await openYou(page);
    for (const width of RANK_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const where = `${rank.label} at ${width}px`;
      const boxes = await rankBoxes(page);
      test.info().annotations.push({ type: "rank-gap", description: `${where}: ${boxes.gap}` });
      expect(boxes.text, where).toBe(rank.label);
      expect.soft(boxes.gap, `${where}: rank to points`).toBeGreaterThanOrEqual(8);
      expect.soft(boxes.emblemGap, `${where}: emblem to rank`).toBeGreaterThanOrEqual(8);
      expect.soft(boxes.outside, `${where}: outside`).toEqual([]);
      expect.soft(boxes.cut, `${where}: ellipsis`).toBe(0);
      // O rank que desce não pode crescer o cartão (o esqueleto tem uma linha).
      const height = heights.get(width) ?? boxes.height;
      heights.set(width, height);
      expect.soft(Math.abs(boxes.height - height), `${where}: card height`).toBeLessThanOrEqual(1);
      // Onde já cabia, continua como no protótipo.
      if (rank.label === "#34 Gold" && (width === 390 || width === 1440)) {
        expect.soft(boxes.oneLine, `${where}: one line`).toBe(true);
      }
    }
  }
});

test("shows a visible focus and filters by keyboard", async ({ page }) => {
  await mockYou(page);
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await openYou(page);
    await mode(page, "All").focus();
    const unmarked: string[] = [];
    let seen = 0;
    for (let step = 0; step < 24; step += 1) {
      const focused = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        if (!element.closest('[data-testid="you"]')) return null;
        const style = getComputedStyle(element);
        return {
          name: element.getAttribute("aria-label") ?? element.textContent?.slice(0, 30) ?? "",
          marked:
            (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== "none",
        };
      });
      if (focused === null) break;
      seen += 1;
      if (!focused.marked) unmarked.push(focused.name);
      await page.keyboard.press("Tab");
    }
    expect(seen).toBeGreaterThanOrEqual(8);
    expect(unmarked, `${viewport.width}px focus`).toEqual([]);
  }
  await mode(page, "Ranked").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/you\?mode=ranked$/);
});

test("saves the acceptance screenshots", async ({ page }) => {
  const folder = process.env.YOU_SHOTS_DIR;
  test.skip(!folder, "Set YOU_SHOTS_DIR to save the review screenshots.");
  test.setTimeout(900_000);
  await page.goto("/you?mode=bogus");
  await stayOnExpired(page);

  const api = await mockYou(page);
  interface Shot {
    readonly name: string;
    readonly path?: string;
    readonly setup: () => unknown;
    readonly ready: () => Promise<unknown>;
  }
  const state = (value: string) => () => expect(screen(page)).toHaveAttribute("data-state", value);
  const open = (index: number, text: string) => async () => {
    await state("ready")();
    await toggle(rows(page).nth(index)).click();
    await expect(page.getByTestId("you-match-panel")).toContainText(text);
  };
  const world = (make: () => World) => () => (api.world = make());
  const match = () => api.world.matches[0]!.matchId;
  const shots: readonly Shot[] = [
    { name: "full", setup: world(WORLDS.full), ready: state("ready") },
    { name: "open-match", setup: world(WORLDS.full), ready: open(0, "Opening hand") },
    { name: "old-match", setup: world(WORLDS.full), ready: open(2, "Played before") },
    { name: "few", setup: world(WORLDS.few), ready: state("ready") },
    { name: "casual", path: "/you?mode=casual", setup: world(WORLDS.full), ready: state("ready") },
    { name: "casual-only", setup: world(WORLDS.casual), ready: state("ready") },
    { name: "new-season", setup: world(WORLDS.fresh), ready: state("ready") },
    { name: "never-played", setup: world(WORLDS.never), ready: state("new") },
    {
      name: "past-season",
      path: `/you?season=${PAST_SEASON}`,
      setup: world(WORLDS.full),
      ready: state("ready"),
    },
    { name: "top", setup: world(WORLDS.top), ready: state("ready") },
    {
      name: "no-result",
      path: `/you?mode=casual&legend=${ANNIE_SLUG}`,
      setup: world(WORLDS.few),
      ready: state("ready"),
    },
    {
      name: "loading",
      setup: () => api.hold("stats"),
      ready: () => expect(page.getByTestId("you-loading")).toBeVisible(),
    },
    { name: "stats-failed", setup: () => (api.stats = 500), ready: state("ready") },
    { name: "matches-failed", setup: () => (api.matches = 500), ready: state("ready") },
    {
      name: "error",
      setup: () => ((api.stats = 500), (api.matches = 500)),
      ready: state("error"),
    },
    {
      name: "detail-failed",
      setup: () => (api.detail = 500),
      ready: open(0, "Couldn’t load this match."),
    },
    {
      name: "more-failed",
      setup: () => (api.more = 500),
      ready: async () => {
        await state("ready")();
        await page.getByRole("button", { name: "Show 12 more" }).click();
        await expect(page.getByTestId("you-more-error")).toBeVisible();
      },
    },
    { name: "session-expired", setup: () => (api.stats = 401), ready: state("expired") },
    { name: "invalid-filter", path: "/you?mode=bogus", setup: () => {}, ready: state("invalid") },
    {
      name: "direct-link",
      path: "match",
      setup: world(WORLDS.full),
      ready: () => expect(page.getByTestId("you-match-panel")).toContainText("Opening hand"),
    },
    {
      name: "match-not-found",
      path: `/you/matches/${FOREIGN_MATCH_ID}`,
      setup: () => {},
      ready: () => expect(page.getByTestId("you-match-not-found")).toBeVisible(),
    },
  ];

  for (const shot of shots) {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        api.stats = api.matches = api.detail = api.more = "ok";
        api.world = WORLDS.full();
        await page.setViewportSize(viewport);
        await setTheme(page, theme);
        const release = shot.setup();
        const path = shot.path === "match" ? `/you/matches/${match()}` : (shot.path ?? "/you");
        await page.goto(path);
        await shot.ready();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.screenshot({
          path: `${folder}/${shot.name}-${viewport.width}x${viewport.height}-${theme}.png`,
          fullPage: true,
        });
        if (shot.name === "loading" && typeof release === "function") release();
      }
    }
  }
});
