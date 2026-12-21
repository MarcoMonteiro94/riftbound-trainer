/**
 * E2E #1178: partida Ranked muda os pontos dos dois lados e, cruzando uma
 * faixa num estado semeado, o resultado promove com o emblema novo e o
 * /leaderboard mostra o rank novo.
 *
 * Dois contextos reais autenticados, fila Ranked, setup e concessão pela UI,
 * sem estado injetado. O estado semeado é só o perfil Ranked da temporada
 * corrente no Postgres local/CI (como no job online do CI).
 */
import postgres from "postgres";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import {
  OVERLAY_THEMES,
  OVERLAY_VIEWPORTS,
  assertOverlay,
  setOverlayTheme,
} from "../support/overlay-matrix";
import { AUTH_STATE_PATHS } from "../support/auth-state";
import { clickHeaderButton } from "../helpers";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

function localDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1" ? raw : null;
  } catch {
    return null;
  }
}

const localDbUrl = localDatabaseUrl();
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
const dbAvailable = localDbUrl !== null && storeKind === "postgres";

// AUTH_STATE_PATHS[k] (k >= 1) is account-k, whose id is 100000(k + 1)-...
const PLAYER_A = "10000010-0000-4000-8000-000000000000";
const PLAYER_B = "10000011-0000-4000-8000-000000000000";

test.skip(
  !dbAvailable,
  "Ranked rank E2E needs a local Postgres (DATABASE_URL + ONLINE_STORE=postgres), as in CI.",
);

test.beforeAll(async () => {
  if (dbAvailable) fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on", trace: "on", screenshot: "on" });

function signedDelta(text: string): number {
  return Number(
    text
      .replace(/\u2212/g, "-")
      .replace(/\+/g, "")
      .trim(),
  );
}

function parseRating(text: string): number {
  return Number(text.replace(/[^\d-]/g, ""));
}

async function playerContext(browser: Browser, storageState: string): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    storageState,
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

const visible = (locator: ReturnType<Page["getByTestId"]>) =>
  locator.isVisible().catch(() => false);

async function advanceSetup(page: Page): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  if (await visible(pick)) await pick.locator("[data-battlefield-index]").first().click();
  const toss = page.getByTestId("turn-order-pick");
  if (await visible(toss)) await toss.getByRole("button", { name: "Go first" }).click();
  const mulligan = page.getByTestId("mulligan");
  if (await visible(mulligan)) await mulligan.getByRole("button", { name: "Keep hand" }).click();
  const ready = page.getByTestId("ready-to-start");
  if (await visible(ready)) {
    const start = ready.getByRole("button", { name: "Start game" });
    if ((await visible(start)) && (await start.isEnabled().catch(() => false))) await start.click();
  }
}

async function passInteractiveSetup(pages: readonly Page[]): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const done = await Promise.all(
      pages.map((page) =>
        page
          .getByTestId("match-header")
          .getByText(/^Turn \d/)
          .isVisible()
          .catch(() => false),
      ),
    );
    if (done.every(Boolean)) return;
    for (const page of pages) await advanceSetup(page);
    await pages[0]!.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

async function pairRanked(pageA: Page, pageB: Page): Promise<void> {
  await Promise.all([pageA.goto("/online?mode=ranked"), pageB.goto("/online?mode=ranked")]);
  await pageA.getByTestId("quick-match").click();
  await expect(pageA.getByTestId("queue-status")).toBeVisible();
  await pageB.getByTestId("quick-match").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup([pageA, pageB]);
  await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
  await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
}

interface ShownRating {
  readonly previous: number;
  readonly after: number;
  readonly delta: number;
  readonly deltaText: string;
  readonly deltaSign: string | null;
}

async function waitRankedResult(page: Page): Promise<ShownRating> {
  const result = page.getByTestId("ranked-result");
  await expect(result).toBeVisible({ timeout: 15_000 });
  await expect(result).toHaveAttribute("data-state", "ready", { timeout: 15_000 });
  const previous = parseRating(
    (await page.getByTestId("ranked-result-previous").textContent()) ?? "",
  );
  const deltaText = ((await page.getByTestId("ranked-result-delta").textContent()) ?? "").trim();
  const delta = signedDelta(deltaText);
  const after = previous + delta;
  await expect(page.getByTestId("ranked-result-rating")).toHaveText(String(after), {
    timeout: 5_000,
  });
  const deltaSign = await page.getByTestId("ranked-result-delta").getAttribute("data-sign");
  return { previous, after, delta, deltaText, deltaSign };
}

async function attachShot(testInfo: TestInfo, name: string, page: Page): Promise<void> {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

async function seedBoundaryProfiles(): Promise<void> {
  const sql = postgres(localDbUrl!, { max: 1, onnotice: () => {} });
  try {
    const season = new Date().toISOString().slice(0, 7);
    // Ambos em Silver com 12 jogos (K=16): A vence e cruza 1600 (Gold); B perde e fica em Silver.
    await sql`
      insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses)
      values
        (${PLAYER_A}, ${season}, 1595, 1595, 12, 6, 6),
        (${PLAYER_B}, ${season}, 1590, 1590, 12, 6, 6)
      on conflict (account_id, season) do update set
        rating = excluded.rating,
        peak_rating = excluded.peak_rating,
        games = excluded.games,
        wins = excluded.wins,
        losses = excluded.losses`;
  } finally {
    await sql.end();
  }
}

async function openLeaderboard(page: Page): Promise<void> {
  const apiResponse = page.waitForResponse(
    (response) => response.url().includes("/api/leaderboard") && response.status() === 200,
  );
  const response = await page.goto("/leaderboard");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/leaderboard$/);
  await apiResponse;
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByTestId("leaderboard-loading")).toHaveCount(0);
  await expect(page.getByTestId("your-rank")).toBeVisible();
}

test("ranked win changes both players' points, promotes to Gold and the leaderboard shows Gold", async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  await seedBoundaryProfiles();
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[9]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[10]!);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pairRanked(pageA, pageB);

    // B concede: A (1595) vence e passa de 1600; B (1590) perde pontos.
    await clickHeaderButton(pageB, "Concede");
    await pageB.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toHaveAttribute("data-outcome", "win");
    await expect(pageB.getByTestId("game-result")).toHaveAttribute("data-outcome", "loss");

    const [shownA, shownB] = await Promise.all([waitRankedResult(pageA), waitRankedResult(pageB)]);
    expect(shownA.previous, "winner previous points").toBe(1595);
    expect(shownA.delta, "winner delta").toBeGreaterThan(0);
    expect(shownA.after, "winner crosses 1600").toBeGreaterThanOrEqual(1600);
    expect(shownA.deltaSign).toBe("positive");
    expect(shownB.previous, "loser previous points").toBe(1590);
    expect(shownB.delta, "loser delta").toBeLessThan(0);
    expect(shownB.after, "loser loses points").toBeLessThan(1590);
    expect(shownB.deltaSign).toBe("negative");

    // Resultado: promoção em destaque com o emblema novo.
    const resultA = pageA.getByTestId("ranked-result");
    await expect(resultA).toHaveAttribute("data-change", "promoted");
    await expect(pageA.getByTestId("ranked-result-change")).toHaveText("Promoted to Gold!");
    await expect(pageA.getByTestId("ranked-result-tier")).toHaveText("Gold");
    await expect(pageA.locator('[data-testid="ranked-result"] svg[data-tier="gold"]')).toHaveCount(
      1,
    );
    await expect(pageA.getByTestId("ranked-result-progress")).toHaveAttribute(
      "role",
      "progressbar",
    );
    await expect(pageA.getByTestId("ranked-result-progress")).toHaveAttribute(
      "aria-label",
      "Progress toward Platinum",
    );
    // B não cruza faixa: sem destaque de promoção.
    await expect(pageB.getByTestId("ranked-result")).toHaveAttribute("data-change", "unchanged");
    await expect(pageB.getByTestId("ranked-result-change")).toHaveCount(0);

    // Os pontos dos dois lados batem com a API do leaderboard.
    for (const [page, shown] of [
      [pageA, shownA],
      [pageB, shownB],
    ] as const) {
      const response = await page.request.get("/api/leaderboard");
      expect(response.status()).toBe(200);
      const body = (await response.json()) as { me?: { rating?: number } | null };
      expect(body.me?.rating, "leaderboard API rating").toBe(shown.after);
    }

    // Screenshot do resultado promovido e matriz de overlays do resultado.
    await attachShot(testInfo, "ranked-result-promoted-1440-dark", pageA);
    for (const viewport of OVERLAY_VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        await expect(resultA).toBeVisible();
        await expect(resultA).toHaveAttribute("data-state", "ready");
        const audit = await assertOverlay(pageA, {
          name: `Promoted result ${viewport.name} ${theme}`,
          root: '[data-testid="game-result"]',
          panel: '[data-testid="game-result"]',
          actions: ["View board", "Rematch", "Leave room"],
          modal: true,
          requireDialogRole: true,
          allowPageScroll: false,
        });
        expect(audit.box, `${viewport.name} ${theme}: box`).not.toBeNull();
        await attachShot(testInfo, `ranked-result-promoted-${viewport.name}-${theme}`, pageA);
      }
    }

    // O leaderboard real mostra o rank novo (emblema + nome) na linha "Your rank".
    const boardA = await contextA.newPage();
    await boardA.setViewportSize({ width: 1440, height: 900 });
    await setOverlayTheme(boardA, "dark");
    await openLeaderboard(boardA);
    const yourRank = boardA.getByTestId("your-rank");
    await expect(boardA.getByTestId("your-rank-line")).toContainText("Your rank: #");
    await expect(boardA.getByTestId("your-rank-tier")).toHaveAttribute("data-tier", "gold");
    await expect(boardA.getByTestId("your-rank-name")).toHaveText("Gold");
    await expect(yourRank).toContainText(String(shownA.after));
    await expect(yourRank.locator('svg[data-tier="gold"]')).toHaveCount(1);
    await expect(boardA.getByTestId("your-rank-progress")).toContainText("to Platinum");
    const meRow = boardA.locator('[data-testid="leaderboard-row"][data-me="true"]');
    const meCard = boardA.locator('[data-testid="leaderboard-card"][data-me="true"]');
    const me = (await meRow.count()) > 0 ? meRow : meCard;
    await expect(me).toHaveCount(1);
    await expect(me).toContainText("Gold");
    await expect(me).toContainText(String(shownA.after));
    await expect(me.locator('[data-testid="leaderboard-rank"]')).toHaveAttribute(
      "data-tier",
      "gold",
    );
    await expect(boardA.getByTestId("leaderboard")).not.toContainText("Provisional");
    await attachShot(testInfo, "leaderboard-rank-new-1440-dark", boardA);

    // A mesma leitura no celular (lista de cards), em light.
    await boardA.setViewportSize({ width: 390, height: 844 });
    await setOverlayTheme(boardA, "light");
    await openLeaderboard(boardA);
    await expect(boardA.getByTestId("your-rank-tier")).toHaveAttribute("data-tier", "gold");
    await expect(boardA.getByTestId("your-rank-name")).toHaveText("Gold");
    await expect(
      boardA.locator(
        '[data-testid="leaderboard-card"][data-me="true"] [data-testid="leaderboard-rank"]',
      ),
    ).toHaveAttribute("data-tier", "gold");
    await attachShot(testInfo, "leaderboard-rank-new-390-light", boardA);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
