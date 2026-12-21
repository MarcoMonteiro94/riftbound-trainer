/**
 * E2E #1177: resultado Ranked mostra a variação de pontos.
 *
 * Dois contextos reais e autenticados (sessão Supabase do mock local), partida
 * Ranked pareada pela fila e decidida por concessão, sem estado injetado: o
 * vencedor vê delta positivo, o perdedor delta negativo, os pontos batem com o
 * `/leaderboard` (quando o Postgres local está presente, como no CI) e o
 * resultado sobrevive à matriz de overlays 1440/390/360/844 em dark/light.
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
const leaderboardAvailable = localDbUrl !== null && storeKind === "postgres";

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on", trace: "on", screenshot: "on" });

function signedDelta(text: string): number {
  const clean = text
    .replace(/\u2212/g, "-")
    .replace(/\+/g, "")
    .trim();
  return Number(clean);
}

function parseRating(text: string): number {
  return Number(text.replace(/[^\d-]/g, ""));
}

async function playerContext(
  browser: Browser,
  storageState: string,
  viewport = { width: 1440, height: 900 },
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { storageState, viewport });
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

async function leaderboardRating(page: Page): Promise<number | null> {
  const response = await page.request.get("/api/leaderboard");
  if (response.status() !== 200) return null;
  const body = (await response.json()) as { me?: { rating?: number } | null };
  return typeof body.me?.rating === "number" ? body.me.rating : null;
}

async function resultClipping(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="game-result"]');
    const panel = root?.querySelector<HTMLElement>('[data-testid="ranked-result"]');
    if (!root || !panel) return { missing: true };
    const rr = root.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const clipped: string[] = [];
    for (const el of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue;
      const clipsX =
        style.overflowX === "hidden" ||
        style.overflowX === "clip" ||
        style.overflowX === "auto" ||
        style.overflowX === "scroll";
      const clipsY =
        style.overflowY === "hidden" ||
        style.overflowY === "clip" ||
        style.overflowY === "auto" ||
        style.overflowY === "scroll";
      const cutX = clipsX && el.scrollWidth > el.clientWidth + 1;
      const cutY = clipsY && el.scrollHeight > el.clientHeight + 1;
      if (cutX || cutY) {
        clipped.push(
          `${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? ""}]:${(el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 28)}`,
        );
      }
    }
    return {
      missing: false,
      panelInside:
        pr.left >= rr.left - 1 &&
        pr.right <= rr.right + 1 &&
        pr.top >= rr.top - 1 &&
        pr.bottom <= rr.bottom + 1,
      panelInViewport:
        pr.left >= -1 &&
        pr.right <= window.innerWidth + 1 &&
        pr.top >= -1 &&
        pr.bottom <= window.innerHeight + 1,
      clipped,
      docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      docOverflowY: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
}

test("ranked result shows the winner's positive delta and the loser's negative delta", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[3]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[4]!);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pairRanked(pageA, pageB);

    // B concede: A vence e sobe, B perde e desce. Sempre o mesmo caminho.
    await clickHeaderButton(pageB, "Concede");
    await pageB.getByRole("button", { name: "Concede game" }).click();

    const resultA = pageA.getByTestId("game-result");
    const resultB = pageB.getByTestId("game-result");
    await expect(resultA).toHaveAttribute("data-outcome", "win");
    await expect(resultB).toHaveAttribute("data-outcome", "loss");
    await expect(resultA).toContainText("Your opponent conceded.");
    await expect(resultB).toContainText("You conceded.");

    const [shownA, shownB] = await Promise.all([waitRankedResult(pageA), waitRankedResult(pageB)]);
    expect(shownA.delta, "winner delta").toBeGreaterThan(0);
    expect(shownA.deltaText.startsWith("+")).toBe(true);
    expect(shownA.deltaSign).toBe("positive");
    expect(shownB.delta, "loser delta").toBeLessThan(0);
    expect(shownB.deltaText.startsWith("\u2212")).toBe(true);
    expect(shownB.deltaSign).toBe("negative");
    expect(shownB.after).toBeLessThan(shownB.previous);

    await expect(pageA.getByTestId("ranked-result-progress")).toHaveAttribute(
      "role",
      "progressbar",
    );
    await expect(pageA.getByTestId("ranked-result-meta")).toContainText("Peak");
    await expect(pageA.getByTestId("ranked-result-meta")).toContainText("Games");
    await expect(resultA).toContainText("Rematch");
    await expect(resultA).toContainText("Leave room");

    if (leaderboardAvailable) {
      const [boardA, boardB] = await Promise.all([
        leaderboardRating(pageA),
        leaderboardRating(pageB),
      ]);
      expect(boardA, "winner rating on /leaderboard").toBe(shownA.after);
      expect(boardB, "loser rating on /leaderboard").toBe(shownB.after);
    } else {
      testInfo.annotations.push({
        type: "note",
        description:
          "Leaderboard cross-check needs local Postgres (ONLINE_STORE=postgres + DATABASE_URL), as in CI.",
      });
    }

    await attachShot(testInfo, "ranked-result-winner-1440-dark", pageA);
    await attachShot(testInfo, "ranked-result-loser-1440-dark", pageB);

    // Matriz de overlays no resultado Ranked: 1440/390/360/844 em dark/light.
    for (const viewport of OVERLAY_VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        await expect(resultA).toBeVisible();
        await expect(pageA.getByTestId("ranked-result")).toHaveAttribute("data-state", "ready");
        const audit = await assertOverlay(pageA, {
          name: `Ranked result ${viewport.name} ${theme}`,
          root: '[data-testid="game-result"]',
          panel: '[data-testid="game-result"]',
          actions: ["View board", "Rematch", "Leave room"],
          modal: true,
          requireDialogRole: true,
          allowPageScroll: false,
        });
        expect(audit.box, `${viewport.name} ${theme}: box`).not.toBeNull();
        const clip = await resultClipping(pageA);
        expect(clip.missing, `${viewport.name} ${theme}: ranked panel`).toBe(false);
        if (!clip.missing) {
          expect(clip.panelInside, `${viewport.name} ${theme}: panel inside result`).toBe(true);
          expect(clip.panelInViewport, `${viewport.name} ${theme}: panel in viewport`).toBe(true);
          expect(clip.clipped, `${viewport.name} ${theme}: clipped`).toEqual([]);
          expect(
            clip.docOverflowX,
            `${viewport.name} ${theme}: doc overflow x`,
          ).toBeLessThanOrEqual(1);
          expect(
            clip.docOverflowY,
            `${viewport.name} ${theme}: doc overflow y`,
          ).toBeLessThanOrEqual(1);
        }
        await testInfo.attach(`ranked-result-${viewport.name}-${theme}.png`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });
      }
    }

    // Voltar ao desktop e conferir que o resultado continua alcançável ao reabrir.
    await pageA.setViewportSize({ width: 1440, height: 900 });
    await setOverlayTheme(pageA, "dark");
    await resultA.getByRole("button", { name: "View board" }).click();
    await expect(resultA).toBeHidden();
    const chip = pageA.getByTestId("game-result-chip");
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("Victory");
    await chip.click();
    await expect(resultA).toBeVisible();
    await expect(pageA.getByTestId("ranked-result")).toHaveAttribute("data-state", "ready");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("crossing a rank band promotes the result with the new emblem (seeded rating)", async ({
  browser,
}, testInfo) => {
  test.skip(!leaderboardAvailable, "Needs local Postgres to seed the boundary rating.");
  test.setTimeout(180_000);
  const accountA = "10000012-0000-4000-8000-000000000000";
  const accountB = "10000013-0000-4000-8000-000000000000";
  const season = new Date().toISOString().slice(0, 7);
  const sql = postgres(localDbUrl!, { max: 1, onnotice: () => {} });
  try {
    await sql`
      insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses)
      values
        (${accountA}, ${season}, 1495, 1495, 12, 6, 6),
        (${accountB}, ${season}, 1505, 1505, 12, 6, 6)
      on conflict (account_id, season) do update set
        rating = excluded.rating,
        peak_rating = excluded.peak_rating,
        games = excluded.games,
        wins = excluded.wins,
        losses = excluded.losses`;
  } finally {
    await sql.end();
  }
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[11]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[12]!);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pairRanked(pageA, pageB);
    await clickHeaderButton(pageB, "Concede");
    await pageB.getByRole("button", { name: "Concede game" }).click();
    const shown = await waitRankedResult(pageA);
    expect(shown.previous).toBe(1495);
    expect(shown.after).toBeGreaterThanOrEqual(1500);
    await expect(pageA.getByTestId("ranked-result")).toHaveAttribute("data-change", "promoted");
    await expect(pageA.getByTestId("ranked-result-change")).toHaveText("Promoted to Silver!");
    await expect(pageA.getByTestId("ranked-result-tier")).toHaveText("Silver");
    await expect(pageA.getByTestId("ranked-result")).toContainText("Promoted to Silver!");
    await expect(
      pageA.locator('[data-testid="ranked-result"] svg[data-tier="silver"]'),
    ).toHaveCount(1);
    await attachShot(testInfo, "ranked-result-promoted-1440-dark", pageA);
    const boardA = await leaderboardRating(pageA);
    expect(boardA).toBe(shown.after);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("casual result shows no ranked rating panel", async ({ browser }) => {
  test.setTimeout(150_000);
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[5]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[6]!);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);
    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageB.getByTestId("quick-match").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await passInteractiveSetup([pageA, pageB]);
    await clickHeaderButton(pageB, "Concede");
    await pageB.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toContainText("Your opponent conceded.");
    await expect(pageA.getByTestId("ranked-result")).toHaveCount(0);
    await expect(pageB.getByTestId("ranked-result")).toHaveCount(0);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
