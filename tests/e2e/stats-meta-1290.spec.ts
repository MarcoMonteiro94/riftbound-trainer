/**
 * E2E da nova tela de Estatísticas do meta (#1290): três abas (Tier list,
 * By Legend, Matchups), filtros Ranked/Casual/All e 7d/30d/Season/All time na
 * URL, voltar do navegador, troca de filtro esmaecida, link direto, link
 * inválido, "Open in deck builder", acessibilidade (44px, foco, contraste AA,
 * overflow) e screenshots das três abas nos cinco tamanhos e dark/light.
 * As APIs `/api/stats/meta*` são mockadas com fixtures que passam no contrato.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  makeDefaultMetaFixture,
  makeFewMatchesFixture,
  makeOldMatchesFixture,
  type MetaFixture,
} from "../support/meta-fixtures";
import type { MetaOverview } from "../../src/lib/stats/meta-contract";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==",
  "base64",
);

const fixtureCache = new Map<string, MetaFixture>();

function volumeFor(mode: string, period: string): number {
  if (mode === "casual") return 6100;
  if (period === "7d") return 3200;
  if (period === "30d") return 9100;
  if (period === "all") return 20500;
  return 14000;
}

function fixtureFor(mode: string, period: string): MetaFixture {
  const key = `${mode}:${period}`;
  const cached = fixtureCache.get(key);
  if (cached !== undefined) return cached;
  const seed =
    812 +
    (mode === "casual" ? 71 : mode === "all" ? 19 : 0) +
    (period === "7d" ? 13 : period === "30d" ? 29 : period === "all" ? 41 : 0);
  const fixture = makeDefaultMetaFixture({
    mode: mode as MetaOverview["mode"],
    period: period as MetaOverview["period"],
    season: period === "season" ? "2031-03" : null,
    volume: volumeFor(mode, period),
    seed,
    updatedAt: "2031-03-22T10:31:00.000Z",
  });
  fixtureCache.set(key, fixture);
  return fixture;
}

async function queryParams(url: URL): Promise<{
  readonly mode: "ranked" | "casual" | "all";
  readonly period: "7d" | "30d" | "season" | "all";
  readonly season: string | null;
  readonly periodLabel: string;
}> {
  const mode = (url.searchParams.get("mode") ?? "ranked") as MetaOverview["mode"];
  const period = (url.searchParams.get("period") ?? "season") as MetaOverview["period"];
  const season = period === "season" ? (url.searchParams.get("season") ?? "2031-03") : null;
  const fixture = fixtureFor(mode, period);
  return { mode, period, season, periodLabel: fixture.overview.periodLabel };
}

interface MockOptions {
  readonly fixture?: MetaFixture;
  readonly currentFixture?: { value: MetaFixture };
  readonly holdMode?: string;
  readonly holdPromise?: { promise: Promise<void>; release: () => void };
  readonly failDetailOnce?: { value: boolean };
  readonly unauthorized?: boolean;
  readonly requests?: string[];
}

async function installMetaApi(page: Page, options: MockOptions = {}): Promise<void> {
  if (process.env.STATS_REAL_ART !== "1") {
    await page.route("**/_next/image*", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
    );
  }
  await page.route("**/api/stats/meta**", async (route: Route) => {
    const url = new URL(route.request().url());
    options.requests?.push(url.pathname + url.search);
    if (options.unauthorized) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ error: "unauthorized", message: "Sign in to continue." }),
      });
      return;
    }
    const filters = await queryParams(url);
    if (
      options.holdMode !== undefined &&
      url.pathname === "/api/stats/meta" &&
      filters.mode === options.holdMode &&
      options.holdPromise !== undefined
    ) {
      await options.holdPromise.promise;
    }
    if (url.pathname === "/api/stats/meta/legend") {
      if (options.failDetailOnce?.value === true) {
        options.failDetailOnce.value = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({ error: "internal_error" }),
        });
        return;
      }
      const legend = url.searchParams.get("legend") ?? "";
      const fixture =
        options.currentFixture?.value ??
        options.fixture ??
        fixtureFor(filters.mode, filters.period);
      const detail = fixture.details[legend];
      if (detail === undefined) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({ error: "unknown_legend" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({
          ...detail,
          mode: filters.mode,
          period: filters.period,
          season: filters.season,
          periodLabel: filters.periodLabel,
        }),
      });
      return;
    }
    if (url.pathname === "/api/stats/meta") {
      const fixture =
        options.currentFixture?.value ??
        options.fixture ??
        fixtureFor(filters.mode, filters.period);
      const body =
        options.fixture !== undefined || options.currentFixture !== undefined
          ? {
              ...fixture.overview,
              mode: filters.mode,
              period: filters.period,
              season: filters.season,
              periodLabel: filters.periodLabel,
            }
          : fixture.overview;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(body),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
}

const isMobileLayout = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

const overflowOf = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function setTheme(page: Page, theme: "dark" | "light"): Promise<void> {
  await page.evaluate((value) => {
    document.documentElement.setAttribute("data-theme", value);
  }, theme);
  // Let the token transitions (120ms quick / 200ms fast) settle before measuring.
  await page
    .waitForFunction(
      () =>
        document.getAnimations().every((animation) => {
          if (animation.playState !== "running") return true;
          const timing = animation.effect?.getTiming();
          return timing?.iterations === Infinity;
        }),
      undefined,
      { timeout: 3000 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(60);
}

async function clippedTextFailures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.querySelector("main");
    if (root === null) return [];
    const failures: string[] = [];
    for (const element of root.querySelectorAll<HTMLElement>("*")) {
      const style = getComputedStyle(element);
      const clippedX = ["hidden", "clip"].includes(style.overflowX);
      const clippedY = ["hidden", "clip"].includes(style.overflowY);
      if (!clippedX && !clippedY) continue;
      if (style.clipPath === "inset(50%)") continue;
      if (element.classList.contains("srOnly")) continue;
      if (element.querySelector("[data-testid='card-art']") !== null) continue;
      const ownText = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      if (ownText === "") continue;
      if (clippedX && element.scrollWidth > element.clientWidth + 1) {
        failures.push(
          `${element.tagName}:${ownText.slice(0, 30)} overflow-x ${element.scrollWidth}>${element.clientWidth}`,
        );
      }
      if (clippedY && element.scrollHeight > element.clientHeight + 1) {
        failures.push(
          `${element.tagName}:${ownText.slice(0, 30)} overflow-y ${element.scrollHeight}>${element.clientHeight}`,
        );
      }
    }
    return failures;
  });
}

async function warmImages(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const step = Math.max(300, window.innerHeight * 0.8);
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    window.scrollTo(0, 0);
    await Promise.all(
      [...document.images].map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener("load", () => resolve(), { once: true });
              image.addEventListener("error", () => resolve(), { once: true });
              setTimeout(resolve, 4000);
            }),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

async function expectTargets44(page: Page, label: string): Promise<void> {
  const failures = await page.evaluate(() => {
    const root = document.querySelector("main");
    if (root === null) return [];
    const elements = [
      ...root.querySelectorAll<HTMLElement>("button, a, input, select, summary, [tabindex]"),
    ];
    const bad: {
      tag: string;
      testId: string | null;
      text: string;
      width: number;
      height: number;
    }[] = [];
    for (const element of elements) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (element.closest("[aria-hidden='true']") !== null) continue;
      if (element.closest("details:not([open])") !== null && element.closest("summary") === null) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.right < 0 || rect.left > window.innerWidth) continue;
      if (rect.height + 0.5 < 44 || rect.width + 0.5 < 44) {
        bad.push({
          tag: element.tagName,
          testId: element.dataset.testid ?? null,
          text: (element.textContent ?? "").trim().slice(0, 36),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
      }
    }
    return bad;
  });
  expect(failures, `${label} touch targets under 44px`).toEqual([]);
}

async function contrastFailures(page: Page, label: string): Promise<void> {
  const failures = await page.evaluate(() => {
    const parse = (value: string): [number, number, number, number] => {
      const rgba = /rgba?\(([^)]+)\)/.exec(value);
      if (rgba !== null) {
        const parts = rgba[1]!
          .split(/[ ,/]+/)
          .filter(Boolean)
          .map(Number);
        return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
      }
      const srgb = /color\(srgb\s+([^)]+)\)/.exec(value);
      if (srgb !== null) {
        const [channels, alphaText] = srgb[1]!.split("/");
        const channelsParts = channels!.trim().split(/\s+/).map(Number);
        const alpha = alphaText === undefined ? 1 : Number(alphaText.trim());
        return [
          (channelsParts[0] ?? 0) * 255,
          (channelsParts[1] ?? 0) * 255,
          (channelsParts[2] ?? 0) * 255,
          Number.isFinite(alpha) ? alpha : 1,
        ];
      }
      return [0, 0, 0, 1];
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
    const root = document.querySelector<HTMLElement>("main");
    if (root === null) return [];
    const elements = [root, ...root.querySelectorAll<HTMLElement>("*")].filter((element) => {
      if (element.closest("svg")) return false;
      if (element.closest("[class*='hatch']")) return false;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (style.clipPath === "inset(50%)") return false;
      if (element.closest("details:not([open])") !== null && element.closest("summary") === null) {
        return false;
      }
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
  });
  expect(failures, `${label} AA contrast failures`).toEqual([]);
}

test("three tabs, filters, fade on change, browser back and direct link", async ({ page }) => {
  test.setTimeout(120_000);
  const requests: string[] = [];
  let releaseHold = () => {};
  const holdPromise = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  await installMetaApi(page, {
    requests,
    holdMode: "casual",
    holdPromise: { promise: holdPromise, release: () => releaseHold() },
  });
  await page.goto("/stats");
  const tier = isMobileLayout(page)
    ? page.getByTestId("stats-tier-list")
    : page.getByTestId("stats-tier-table");
  await expect(tier).toBeVisible();
  await expect(page.getByTestId("stats-sample-meta")).toContainText("Ranked · This season");
  const rankedMatches = await page.getByTestId("stats-sample").innerText();

  // Accessibility of the table/list and full Legend names.
  if (!isMobileLayout(page)) {
    const headers = page.getByTestId("stats-tier-table").locator("thead th");
    expect(await headers.count()).toBeGreaterThan(5);
    expect(await headers.first().getAttribute("scope")).toBe("col");
    await expect(page.locator("th[aria-sort='descending']")).toHaveCount(1);
    await expect(page.getByTestId("stats-tier-table")).toContainText("Seraphine");
  } else {
    await expect(page.getByTestId("stats-tier-list")).toContainText("Seraphine");
  }

  // Search state: filter with no result and Clear search.
  await page.getByTestId("stats-search").fill("Katarina");
  await expect(page.getByTestId("stats-search-empty")).toContainText("No Legend matches");
  await page.getByTestId("stats-clear-search").click();
  await expect(tier).toBeVisible();

  // By Legend tab + Legend picker.
  await page.getByTestId("stats-tab-legend").click();
  await expect(page).toHaveURL(/tab=legend/);
  await expect(page.getByTestId("stats-legend-view")).toBeVisible();
  await expect(page.getByTestId("stats-cards-section")).toBeVisible();
  await page.getByTestId("stats-legend-select").selectOption("Garen - Might of Demacia");
  await expect(page).toHaveURL(/legend=Garen/);
  await expect(page.getByTestId("stats-legend-view")).toContainText("Garen");
  await expect(page.getByTestId("stats-matchups-section")).toBeVisible();
  const matchupCards = page.getByTestId("stats-matchup-card");
  await expect(matchupCards.first()).toHaveAttribute("aria-label", / - .*: /);
  const beforeLegend = await page.getByTestId("stats-legend-select").inputValue();
  await matchupCards.first().click();
  await expect(page.getByTestId("stats-legend-select")).not.toHaveValue(beforeLegend);
  await expect(page).toHaveURL(/legend=/);

  // Matchups tab.
  await page.getByTestId("stats-tab-matchups").click();
  await expect(page).toHaveURL(/tab=matchups/);
  if (isMobileLayout(page)) {
    await expect(page.getByTestId("stats-matchup-phone")).toBeVisible();
  } else {
    await expect(page.getByTestId("stats-matchup-grid")).toBeVisible();
    const rowButtons = page.getByTestId("stats-matrix-row-button");
    expect(await rowButtons.count()).toBeGreaterThan(1);
    expect(await rowButtons.first().getAttribute("aria-label")).toContain(" - ");
  }

  // Filter change fades old numbers without removing the view; response then swaps numbers.
  await page.getByTestId("stats-mode-casual").click();
  await expect(page).toHaveURL(/mode=casual/);
  await expect(page.getByTestId("stats-view")).toHaveAttribute("data-stale", "true");
  await expect(page.getByTestId("stats-view")).toHaveAttribute("aria-busy", "true");
  await expect(page.getByTestId("stats-sample")).toContainText(
    rankedMatches.trim().split(/\s+/)[0]!,
  );
  await expect(page.getByTestId("stats-tab-matchups")).toHaveAttribute("aria-selected", "true");
  releaseHold();
  await expect(page.getByTestId("stats-view")).not.toHaveAttribute("data-stale", "true");
  const casualMatches = await page.getByTestId("stats-sample").innerText();
  expect(casualMatches).not.toBe(rankedMatches);
  await expect(page.getByTestId("stats-mode-casual")).toHaveAttribute("aria-pressed", "true");

  // Browser Back restores the previous tab and filter state from the URL.
  await page.goBack();
  await expect(page).toHaveURL(/tab=matchups/);
  await expect(page).not.toHaveURL(/mode=casual/);
  await expect(page.getByTestId("stats-mode-ranked")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("stats-tab-matchups")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("stats-view")).not.toHaveAttribute("data-stale", "true");

  // Direct link carries tab, Legend, mode and period; returning to the page keeps them.
  await page.goto(
    "/stats?tab=legend&legend=Seraphine+-+Starry-Eyed+Songstress&mode=casual&period=7d",
  );
  await expect(page.getByTestId("stats-tab-legend")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("stats-mode-casual")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("stats-legend-select")).toHaveValue(
    "Seraphine - Starry-Eyed Songstress",
  );
  await expect(page.getByTestId("stats-legend-view").locator("h2")).toHaveText("Seraphine");
  await expect(page.getByTestId("stats-legend-view")).toContainText("Starry-Eyed Songstress");
  await expect(page.getByTestId("stats-period-select")).toHaveValue("7d");
  // A long name wraps without being clipped.
  const heroTitleFits = await page.evaluate(() => {
    const title = document.querySelector<HTMLElement>("main h2");
    if (title === null) return true;
    return title.scrollWidth <= title.clientWidth + 1;
  });
  expect(heroTitleFits).toBe(true);
});

test("Open in deck builder loads the popular deck list", async ({ page }) => {
  test.setTimeout(120_000);
  await installMetaApi(page);
  await page.goto("/stats?tab=legend&legend=Annie+-+Dark+Child");
  await expect(page.getByTestId("stats-decks-section")).toBeVisible();
  const open = page.getByTestId("stats-open-deck").first();
  await expect(open).toHaveText("Open in deck builder");
  await open.click();
  await expect(page).toHaveURL(/\/decks\/new\?list=/);
  await expect(page.getByTestId("deck-editor")).toBeVisible();
  await expect(page.getByTestId("deck-editor")).toContainText("Annie");
  await expect(page.getByTestId("deck-editor")).toContainText("Pouty Poro");
});

test("invalid Legend link falls back and a failed detail section stays inline", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const failDetailOnce = { value: true };
  await installMetaApi(page, { failDetailOnce });
  await page.goto("/stats?tab=legend&legend=Nobody+-+Unknown");
  await expect(page.getByTestId("stats-bad-legend")).toBeVisible();
  await expect(page.getByTestId("stats-bad-legend")).toContainText(
    "Showing the most played one instead",
  );
  await expect(page.getByTestId("stats-detail-error")).toBeVisible();
  await expect(page.getByTestId("stats-matchups-section")).toBeVisible();
  await page.getByTestId("stats-detail-retry").click();
  await expect(page.getByTestId("stats-cards-section")).toBeVisible();
  await expect(page.getByTestId("stats-detail-error")).toHaveCount(0);
});

test("keyboard focus ring, table semantics and no horizontal overflow on phones", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await installMetaApi(page);
  await page.goto("/stats");
  await expect(page.getByTestId("stats-tier-list")).toBeVisible();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  await page.getByTestId("stats-tab-legend").click();
  await expect(page.getByTestId("stats-legend-view")).toBeVisible();
  await expect(page.getByTestId("stats-cards-section")).toBeVisible();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  await page.getByTestId("stats-tab-matchups").click();
  await expect(page.getByTestId("stats-matchup-phone")).toBeVisible();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  await page.getByTestId("stats-tab-tier").click();
  // Find the Tier list tab with keyboard so :focus-visible applies.
  for (let index = 0; index < 80; index += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(
      () => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null,
    );
    if (focused === "stats-tab-tier") break;
  }
  const tab = page.getByTestId("stats-tab-tier");
  const outline = await tab.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
    };
  });
  expect(outline.style).toBe("solid");
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test.describe("screenshots and viewport matrix", () => {
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ] as const;
  const tabs = ["tier", "legend", "matchups"] as const;

  test("visual metrics: 62/68 rows, border-box, mono play rate and long names at 1024, 390 and 360", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "matrix runs once with setViewportSize");
    test.setTimeout(180_000);
    await installMetaApi(page);

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/stats?period=season&season=2031-03&mode=ranked");
    await expect(page.getByTestId("stats-tier-table")).toBeVisible();
    const tier = await page.evaluate(() => {
      const table = document.querySelector<HTMLElement>('[data-testid="stats-tier-table"]')!;
      const row = table.querySelector<HTMLElement>('[data-testid="stats-tier-row"]')!;
      const cells = [...row.children] as HTMLElement[];
      const games = getComputedStyle(cells[2]!);
      const rate = getComputedStyle(cells[9]!);
      const names = [
        ...table.querySelectorAll<HTMLElement>('[data-testid="stats-tier-legend-name"]'),
      ].map((element) => ({
        text: element.textContent ?? "",
        height: element.getBoundingClientRect().height,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        whiteSpace: getComputedStyle(element).whiteSpace,
      }));
      return {
        rowHeight: row.getBoundingClientRect().height,
        boxSizing: getComputedStyle(cells[0]!).boxSizing,
        gamesFont: games.fontFamily,
        rateFont: rate.fontFamily,
        gamesSize: games.fontSize,
        rateSize: rate.fontSize,
        gamesAlign: games.textAlign,
        rateAlign: rate.textAlign,
        firstWidth: cells[0]!.getBoundingClientRect().width,
        legendWidth: cells[1]!.getBoundingClientRect().width,
        names,
      };
    });
    expect(tier.boxSizing).toBe("border-box");
    expect(tier.rowHeight).toBeGreaterThanOrEqual(61);
    expect(tier.rowHeight).toBeLessThanOrEqual(63);
    expect(tier.rateFont).toBe(tier.gamesFont);
    expect(tier.rateSize).toBe(tier.gamesSize);
    expect(tier.rateAlign).toBe(tier.gamesAlign);
    expect(tier.firstWidth).toBeLessThanOrEqual(56);
    expect(tier.legendWidth).toBeGreaterThanOrEqual(130);
    const seraphine = tier.names.find((name) => name.text.includes("Seraphine"));
    expect(seraphine).toBeDefined();
    expect(seraphine!.height).toBeLessThanOrEqual(22);
    expect(seraphine!.whiteSpace).toBe("nowrap");
    for (const name of tier.names) {
      expect(name.scrollWidth, `${name.text} overflow`).toBeLessThanOrEqual(name.clientWidth + 1);
    }

    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
      { width: 360, height: 740 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/stats?tab=legend&period=season&season=2031-03&mode=ranked");
      await expect(page.getByTestId("stats-cards-section")).toBeVisible();
      const heroGap = await page
        .getByTestId("stats-legend-hero")
        .evaluate((element) => getComputedStyle(element).gap);
      expect(heroGap).toBe(viewport.width >= 980 ? "12px" : "16px");
      for (const itemId of ["stats-card-item", "stats-battlefield-item", "stats-mirror-card"]) {
        const item = page.getByTestId(itemId).first();
        await expect(item, itemId).toBeVisible();
        const delta = await item.evaluate((element) => {
          const title = element.querySelector<HTMLElement>('[data-testid="stats-tile-title"]')!;
          const body = element.querySelector<HTMLElement>('[data-testid="stats-tile-body"]')!;
          const style = getComputedStyle(body);
          return (
            title.getBoundingClientRect().left -
            (body.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft))
          );
        });
        expect(Math.abs(delta), `${itemId} title left`).toBeLessThanOrEqual(1);
      }
      const names = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-testid="stats-matchup-name"]')].map(
          (element) => {
            const style = getComputedStyle(element);
            return {
              text: element.textContent ?? "",
              overflowWrap: style.overflowWrap,
              wordBreak: style.wordBreak,
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth,
            };
          },
        ),
      );
      expect(names.length).toBeGreaterThan(0);
      expect(
        names.some((name) =>
          ["Mordekaiser", "Seraphine", "Miss Fortune", "Renata Glasc"].some((word) =>
            name.text.includes(word),
          ),
        ),
      ).toBe(true);
      for (const name of names) {
        expect(name.overflowWrap, `${name.text} wrap`).toBe("normal");
        expect(name.wordBreak, `${name.text} word-break`).toBe("normal");
        expect(name.scrollWidth, `${name.text} overflow`).toBeLessThanOrEqual(name.clientWidth + 1);
      }
      await page.getByTestId("stats-legend-select").selectOption("Mordekaiser - Iron Revenant");
      await expect(page.getByTestId("stats-legend-view").locator("h2")).toHaveText("Mordekaiser");
      const heading = await page.evaluate(() => {
        const element = document.querySelector<HTMLElement>(
          '[data-testid="stats-legend-view"] h2',
        )!;
        const style = getComputedStyle(element);
        return {
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overflowWrap: style.overflowWrap,
        };
      });
      expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1);
      expect(heading.overflowWrap).toBe("normal");

      if (viewport.width < 980) {
        await page.goto("/stats?period=season&season=2031-03&mode=ranked");
        await expect(page.getByTestId("stats-tier-list")).toBeVisible();
        const summary = await page
          .locator('[data-testid="stats-tier-phone-row"] summary')
          .first()
          .boundingBox();
        expect(summary).not.toBeNull();
        expect(summary!.height).toBeGreaterThanOrEqual(67);
        expect(summary!.height).toBeLessThanOrEqual(69);
        expect(await overflowOf(page)).toBeLessThanOrEqual(0);
      }
    }
  });

  test("three tabs at five viewports in dark and light: no overflow, 44px, AA contrast and screenshots", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "matrix runs once with setViewportSize");
    test.setTimeout(420_000);
    await installMetaApi(page);
    const outDir = process.env.STATS_SCREENSHOTS_DIR;
    if (outDir !== undefined) fs.mkdirSync(outDir, { recursive: true });
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/stats");
      const mobile = viewport.width < 980;
      await expect(
        mobile ? page.getByTestId("stats-tier-list") : page.getByTestId("stats-tier-table"),
      ).toBeVisible();
      for (const tab of tabs) {
        if (tab === "legend") {
          await page.getByTestId("stats-tab-legend").click();
          await expect(page.getByTestId("stats-cards-section")).toBeVisible();
        } else if (tab === "matchups") {
          await page.getByTestId("stats-tab-matchups").click();
          await expect(
            mobile
              ? page.getByTestId("stats-matchup-phone")
              : page.getByTestId("stats-matchup-grid"),
          ).toBeVisible();
        }
        if (outDir !== undefined) await warmImages(page);
        for (const theme of ["dark", "light"] as const) {
          await setTheme(page, theme);
          const label = `${tab} ${viewport.width}x${viewport.height} ${theme}`;
          expect(await overflowOf(page), `${label} horizontal overflow`).toBeLessThanOrEqual(0);
          expect(await clippedTextFailures(page), `${label} clipped text`).toEqual([]);
          await expectTargets44(page, label);
          await contrastFailures(page, label);
          if (outDir !== undefined) {
            await page.screenshot({
              type: "jpeg",
              quality: 82,
              path: path.join(outDir, `${tab}-${viewport.width}x${viewport.height}-${theme}.jpg`),
            });
            if (
              tab === "legend" &&
              theme === "dark" &&
              (viewport.width === 1440 || viewport.width === 390)
            ) {
              await page.screenshot({
                type: "jpeg",
                quality: 82,
                fullPage: true,
                path: path.join(
                  outDir,
                  `legend-full-${viewport.width}x${viewport.height}-dark.jpg`,
                ),
              });
            }
          }
        }
      }
    }
  });

  test("few matches and old matches (Not tracked yet) screenshots in all tabs at 1440 and 390", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "matrix runs once with setViewportSize");
    test.setTimeout(300_000);
    const outDir = process.env.STATS_SCREENSHOTS_DIR;
    if (outDir !== undefined) fs.mkdirSync(outDir, { recursive: true });
    const states = [
      { name: "few", fixture: makeFewMatchesFixture() },
      { name: "old", fixture: makeOldMatchesFixture() },
    ] as const;
    const currentFixture = { value: states[0].fixture as MetaFixture };
    await installMetaApi(page, { currentFixture });
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      const mobile = viewport.width < 980;
      for (const state of states) {
        currentFixture.value = state.fixture;
        for (const tab of tabs) {
          await page.goto(`/stats?tab=${tab}&period=season&season=2031-03&mode=ranked`);
          if (tab === "tier") {
            await expect(
              mobile ? page.getByTestId("stats-tier-list") : page.getByTestId("stats-tier-table"),
            ).toBeVisible();
            if (state.name === "few") {
              await expect(
                mobile ? page.getByTestId("stats-tier-list") : page.getByTestId("stats-tier-table"),
              ).toContainText("Not enough games yet");
            }
          } else if (tab === "legend") {
            await expect(page.getByTestId("stats-legend-view")).toBeVisible();
            await expect(page.getByTestId("stats-cards-section")).toBeVisible();
            if (state.name === "old") {
              await expect(page.getByTestId("stats-not-tracked").first()).toContainText(
                "Not tracked yet",
              );
            } else {
              await expect(page.getByTestId("stats-few-message").first()).toContainText(
                "games. Cards, hands and decks show up after that.",
              );
            }
          } else {
            await expect(
              mobile
                ? page.getByTestId("stats-matchup-phone")
                : page.getByTestId("stats-matchup-grid"),
            ).toBeVisible();
            if (state.name === "old" && !mobile) {
              await expect(page.getByTestId("stats-matrix-order-note")).toHaveText(
                "Going 1st / 2nd not tracked yet for these matches.",
              );
              await expect(page.getByTestId("stats-matchup-grid")).not.toContainText(
                "Not tracked yet",
              );
            }
          }
          await setTheme(page, "dark");
          if (outDir !== undefined) {
            await warmImages(page);
            await page.screenshot({
              type: "jpeg",
              quality: 82,
              fullPage: true,
              path: path.join(
                outDir,
                `${state.name}-${tab}-${viewport.width}x${viewport.height}-dark.jpg`,
              ),
            });
          }
        }
      }
    }
  });
});
