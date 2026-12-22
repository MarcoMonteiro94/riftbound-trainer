/**
 * E2E sem mock da tela de Estatísticas do meta (#1290): semeia o Postgres
 * local/CI com `seedLargeMetaDataset` (#1289) numa temporada exclusiva por
 * projeto e confere as três abas e o filtro contra as APIs reais
 * `/api/stats/meta*`. O teste de visitante (redirect para /login e 401 nas
 * duas APIs) não depende do banco e roda até sem DATABASE_URL.
 */
import postgres from "postgres";
import { expect, test, type Page, type Response } from "@playwright/test";
import type { MetaLegendDetail, MetaOverview } from "../../src/lib/stats/meta-contract";
import { formatPercent } from "../../src/lib/stats/meta-math";
import { optionalLocalStatsDatabase } from "../support/stats-database";
import { seedLargeMetaDataset } from "../support/meta-stats-seed";

const BASE_SEASON = "2032-03";
const MATCHES = 1_200;
const localDb = optionalLocalStatsDatabase();

const isMobileLayout = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

function splitLegend(name: string): { readonly name: string; readonly epithet: string } {
  const index = name.indexOf(" - ");
  return index === -1
    ? { name, epithet: "" }
    : { name: name.slice(0, index), epithet: name.slice(index + 3) };
}

function mostPlayed(overview: MetaOverview): MetaOverview["legends"][number] {
  return [...overview.legends].sort((a, b) => {
    if (b.games !== a.games) return b.games - a.games;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.legend < b.legend ? -1 : a.legend > b.legend ? 1 : 0;
  })[0]!;
}

const isOverviewResponse = (response: Response, season: string) => {
  if (response.status() !== 200) return false;
  const url = new URL(response.url());
  return url.pathname === "/api/stats/meta" && url.searchParams.get("season") === season;
};

const isLegendResponse = (response: Response, season: string, legend: string) => {
  if (response.status() !== 200) return false;
  const url = new URL(response.url());
  return (
    url.pathname === "/api/stats/meta/legend" &&
    url.searchParams.get("season") === season &&
    url.searchParams.get("legend") === legend
  );
};

test("guests are redirected from /stats and both meta APIs answer 401", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const guestPage = await guest.newPage();
    const path = `/stats?period=season&season=${BASE_SEASON}&mode=ranked`;
    await guestPage.goto(path);
    await expect(guestPage).toHaveURL(/\/login\?next=/);
    const next = new URL(guestPage.url()).searchParams.get("next");
    expect(next).toBe(path);
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();

    for (const apiPath of [
      `/api/stats/meta?period=season&season=${BASE_SEASON}&mode=ranked`,
      `/api/stats/meta/legend?period=season&season=${BASE_SEASON}&mode=ranked&legend=${encodeURIComponent("Annie - Dark Child")}`,
    ]) {
      const response = await guest.request.get(apiPath);
      expect(response.status(), apiPath).toBe(401);
      expect(await response.json()).toEqual({
        error: "unauthorized",
        message: "Sign in to continue.",
      });
      expect(response.headers()["cache-control"]).toBe("no-store");
    }
  } finally {
    await guest.close();
  }
});

test.describe("seeded meta stats against Postgres (#1290)", () => {
  test.skip(
    localDb === null,
    "Meta stats real E2E needs a local test Postgres in DATABASE_URL (never production).",
  );

  test("tabs, filter and real API data stay consistent", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // Cada projeto usa uma temporada própria para não colidir entre workers paralelos.
    const mobile = testInfo.project.name === "mobile";
    const season = mobile ? "2032-04" : BASE_SEASON;
    const idOffset = mobile ? 10_000 : 0;
    const sql = postgres(localDb!, { max: 1, onnotice: () => {} });

    try {
      await sql`delete from match_history where season = ${season}`;
      await seedLargeMetaDataset(sql, {
        matches: MATCHES,
        season,
        seed: 1290,
        batchSize: 600,
        idOffset,
      });

      const overviewResponse = page.waitForResponse((response) =>
        isOverviewResponse(response, season),
      );
      await page.goto(`/stats?period=season&season=${season}&mode=ranked`);
      const overview = (await (await overviewResponse).json()) as MetaOverview;
      expect(overview.matches).toBeGreaterThan(0);
      expect(overview.legends.length).toBeGreaterThanOrEqual(6);
      await expect(page.getByTestId("stats-sample")).toContainText(
        overview.matches.toLocaleString("en-US"),
      );
      const top = mostPlayed(overview);
      expect(top.games).toBeGreaterThanOrEqual(20);

      if (isMobileLayout(page)) {
        await expect(page.getByTestId("stats-tier-list")).toBeVisible();
      } else {
        await expect(page.getByTestId("stats-tier-table")).toBeVisible();
        await expect(page.locator("thead th[aria-sort='descending']")).toHaveCount(1);
      }
      const tierRow = page.locator(
        `[data-testid="stats-tier-row"][data-legend="${top.legend}"]:visible, ` +
          `[data-testid="stats-tier-phone-row"][data-legend="${top.legend}"]:visible`,
      );
      await expect(tierRow).toBeVisible();
      await expect(tierRow).toContainText(top.games.toLocaleString("en-US"));
      await expect(tierRow).toContainText(formatPercent(top.wins / top.games));

      // By Legend: the fallback Legend is the most played one from the real overview.
      const detailResponse = page.waitForResponse((response) =>
        isLegendResponse(response, season, top.legend),
      );
      await page.getByTestId("stats-tab-legend").click();
      const detail = (await (await detailResponse).json()) as MetaLegendDetail;
      expect(detail.legend).toBe(top.legend);
      await expect(page).toHaveURL(/tab=legend/);
      await expect(page.getByTestId("stats-legend-view")).toBeVisible();
      await expect(page.getByTestId("stats-legend-select")).toHaveValue(top.legend);
      await expect(page.getByTestId("stats-legend-view")).toContainText(
        top.legend.split(" - ")[0]!,
      );
      await expect(page.getByTestId("stats-legend-view")).toContainText(
        formatPercent(top.wins / top.games),
      );
      await expect(page.getByTestId("stats-cards-section")).toBeVisible();
      expect(detail.lists).toBeGreaterThanOrEqual(20);
      expect(detail.cards.length).toBeGreaterThan(0);
      const topCard = [...detail.cards].sort(
        (a, b) =>
          b.lists - a.lists ||
          b.totalCopies - a.totalCopies ||
          (a.card < b.card ? -1 : a.card > b.card ? 1 : 0),
      )[0]!;
      await expect(page.getByTestId("stats-cards-grid")).toContainText(
        topCard.card.replace(" - ", " · "),
      );
      expect(detail.hands.tracked).toBeGreaterThan(0);
      if (detail.hands.tracked >= 20) {
        await expect(page.getByTestId("stats-hands")).toBeVisible();
      }
      if (detail.popularDecks.length > 0) {
        const open = page.getByTestId("stats-open-deck").first();
        await expect(open).toHaveText("Open in deck builder");
        await expect(open).toHaveAttribute("href", /\/decks\/new\?list=/);
      }

      // Switching Legend fetches that Legend's real detail, then returns to the top one.
      const other = overview.legends.find((entry) => entry.legend !== top.legend)!;
      const otherDetailResponse = page.waitForResponse((response) =>
        isLegendResponse(response, season, other.legend),
      );
      await page.getByTestId("stats-legend-select").selectOption(other.legend);
      const otherDetail = (await (await otherDetailResponse).json()) as MetaLegendDetail;
      expect(otherDetail.legend).toBe(other.legend);
      await expect(page.getByTestId("stats-legend-select")).toHaveValue(other.legend);
      await expect(page.getByTestId("stats-legend-view")).toContainText(
        splitLegend(other.legend).name,
      );
      await expect(page.getByTestId("stats-legend-view")).toContainText(
        other.games.toLocaleString("en-US"),
      );
      const topDetailResponse = page.waitForResponse((response) =>
        isLegendResponse(response, season, top.legend),
      );
      await page.getByTestId("stats-legend-select").selectOption(top.legend);
      await expect((await topDetailResponse).status()).toBe(200);
      await expect(page.getByTestId("stats-legend-select")).toHaveValue(top.legend);

      // The matchup card for the most played opponent carries the real cell numbers.
      const opponentCell = [...overview.cells]
        .filter((cell) => cell.legend === top.legend && cell.opponent !== top.legend)
        .sort((a, b) => b.games - a.games)[0];
      if (opponentCell !== undefined && opponentCell.games >= 20) {
        const card = page.locator(
          `[data-testid="stats-matchup-card"][data-legend="${opponentCell.opponent}"]:visible`,
        );
        await expect(card).toHaveAttribute("aria-label", new RegExp(`^${opponentCell.opponent}:`));
        await expect(card).toContainText(opponentCell.games.toLocaleString("en-US"));
        await expect(card).toContainText(formatPercent(opponentCell.wins / opponentCell.games, 0));
      }

      // Matchups tab uses the same overview data and accessible controls.
      await page.getByTestId("stats-tab-matchups").click();
      await expect(page).toHaveURL(/tab=matchups/);
      if (isMobileLayout(page)) {
        await expect(page.getByTestId("stats-matchup-phone")).toBeVisible();
        await expect(page.getByTestId("stats-matchup-legend-select")).toHaveValue(top.legend);
      } else {
        await expect(page.getByTestId("stats-matchup-grid")).toBeVisible();
        const rowButton = page.locator(
          `[data-testid="stats-matrix-row-button"][aria-label="${top.legend}"]`,
        );
        await expect(rowButton).toBeVisible();
        const row = rowButton.locator("xpath=ancestor::tr");
        if (opponentCell !== undefined && opponentCell.games >= 20) {
          await expect(row.locator(`td[data-legend="${opponentCell.opponent}"]`)).toContainText(
            formatPercent(opponentCell.wins / opponentCell.games, 0),
          );
        }
      }

      // Filter by mode: a real request returns the casual totals and the header follows.
      const casualResponse = page.waitForResponse((response) => {
        if (response.status() !== 200) return false;
        const url = new URL(response.url());
        return (
          url.pathname === "/api/stats/meta" &&
          url.searchParams.get("mode") === "casual" &&
          url.searchParams.get("season") === season
        );
      });
      await page.getByTestId("stats-mode-casual").click();
      await expect(page).toHaveURL(/mode=casual/);
      const casual = (await (await casualResponse).json()) as MetaOverview;
      expect(casual.mode).toBe("casual");
      expect(casual.matches).toBeGreaterThan(0);
      await expect(page.getByTestId("stats-sample")).toContainText(
        casual.matches.toLocaleString("en-US"),
      );
      await expect(page.getByTestId("stats-mode-casual")).toHaveAttribute("aria-pressed", "true");

      // Period filter follows the layout (segmented buttons on desktop, select on phones).
      const periodAll = page.waitForResponse((response) => {
        if (response.status() !== 200) return false;
        const url = new URL(response.url());
        return (
          url.pathname === "/api/stats/meta" &&
          url.searchParams.get("period") === "all" &&
          url.searchParams.get("mode") === "casual"
        );
      });
      if (isMobileLayout(page)) {
        await page.getByTestId("stats-period-select").selectOption("all");
      } else {
        await page.getByTestId("stats-period-all").click();
      }
      await expect(page).toHaveURL(/period=all/);
      const all = (await (await periodAll).json()) as MetaOverview;
      expect(all.period).toBe("all");
      await expect(page.getByTestId("stats-sample")).toContainText(
        all.matches.toLocaleString("en-US"),
      );

      // The API contract: ranked + casual = all modes, and no PII leaks on the real page.
      // Parallel E2E specs can delete ranked matches in the same DB between the
      // three reads; re-read all three until one consistent snapshot lands.
      await expect(async () => {
        const rankedApi = await page.request.get("/api/stats/meta?period=all&mode=ranked");
        const casualApi = await page.request.get("/api/stats/meta?period=all&mode=casual");
        const allModesApi = await page.request.get("/api/stats/meta?period=all&mode=all");
        expect(rankedApi.status()).toBe(200);
        expect(casualApi.status()).toBe(200);
        expect(allModesApi.status()).toBe(200);
        const rankedPayload = (await rankedApi.json()) as MetaOverview;
        const casualPayload = (await casualApi.json()) as MetaOverview;
        const allModesPayload = (await allModesApi.json()) as MetaOverview;
        expect(all.matches).toBe(casualPayload.matches);
        expect(rankedPayload.matches + casualPayload.matches).toBe(allModesPayload.matches);
      }).toPass({ timeout: 15_000 });
      const raw = JSON.stringify(overview);
      expect(raw).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      expect(raw).not.toContain("@");
      expect(raw).not.toContain("Meta Deck");
      const html = await page.getByTestId("stats").innerText();
      expect(html).not.toContain("@");
      expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    } finally {
      await sql`delete from match_history where season = ${season}`;
      await sql.end();
    }
  });
});
