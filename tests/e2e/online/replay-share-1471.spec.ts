/**
 * #1471: o replay compartilhado por link. Quem jogou copia o link no replay;
 * outra conta, que não jogou, chega sem sessão, passa pelo login, volta para o
 * replay e vai até o fim, sem abrir o detalhe da partida. Capturas de aceite em
 * `REPLAY_SHOTS_DIR` quando definido. Precisa de Postgres local em DATABASE_URL.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { optionalLocalStatsDatabase } from "../../support/stats-database";
import { clickHeaderButton } from "../helpers";
import { E2E_EXTRA_ACCOUNTS } from "../support/auth-state";
import { escapeRe, expectReplayScreen, resultScore } from "../support/replay-screen-1425";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";
import { passSetup } from "./setup";

const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
test.skip(
  optionalLocalStatsDatabase() === null || storeKind !== "postgres",
  "Replay sharing E2E needs a local test Postgres in DATABASE_URL (never production).",
);

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1000, height: 800 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

let fixture: OnlineFixture | null = null;

test.beforeAll(async () => {
  if (optionalLocalStatsDatabase() === null || storeKind !== "postgres") return;
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

async function playerContext(browser: Browser): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  await context.addInitScript((url) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      url;
  }, fixture!.wsUrl);
  return context;
}

async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.REPLAY_SHOTS_DIR;
  if (folder === undefined) return;
  const size = page.viewportSize()!;
  await page.screenshot({ path: `${folder}/${name}-${size.width}x${size.height}.png` });
}

/** Nada rola, o botão tem 44 px e não cobre outro controle. */
async function expectShareFits(page: Page): Promise<void> {
  const found = await page.evaluate(() => {
    const scroll = document.scrollingElement!;
    const problems: string[] = [];
    if (scroll.scrollWidth > innerWidth || scroll.scrollHeight > innerHeight) {
      problems.push("scrolls");
    }
    const button = document.querySelector<HTMLElement>('[data-testid="replay-copy-link"]')!;
    const box = button.getBoundingClientRect();
    if (box.width < 43.5 || box.height < 43.5) problems.push("small");
    if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) problems.push("cut");
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (!button.contains(top)) problems.push("covered");
    const others = document.querySelectorAll<HTMLElement>(
      '[data-testid="replay"] > :not([data-testid="replay-board"]) :is(button, a), [data-testid="replay"] > :is(button, a)',
    );
    for (const other of others) {
      if (other === button) continue;
      const rect = other.getBoundingClientRect();
      if (rect.width === 0) continue;
      if (
        rect.left < box.right - 0.5 &&
        rect.right > box.left + 0.5 &&
        rect.top < box.bottom - 0.5 &&
        rect.bottom > box.top + 0.5
      ) {
        problems.push(`overlaps: ${other.getAttribute("aria-label") ?? other.textContent}`);
      }
    }
    return problems;
  });
  expect(found, JSON.stringify(page.viewportSize())).toEqual([]);
}

test("a player copies the replay link and another account watches it to the end", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const host = await playerContext(browser);
  const sharer = await playerContext(browser);
  await sharer.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Outra conta, que não jogou e ainda não entrou.
  const visitor = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1440, height: 900 },
  });
  try {
    const hostPage = await host.newPage();
    const sharerPage = await sharer.newPage();
    await hostPage.goto("/online?seed=7");
    await createRoom(hostPage, { name: "Ana" });
    await expect(hostPage).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await hostPage.getByTestId("online-room-code").textContent())!.trim();
    await sharerPage.goto(`/online/room/${code}`);
    await expect(sharerPage.getByTestId("online-lobby")).toBeVisible();
    await expect(hostPage.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
    await hostPage.getByTestId("online-ready").click();
    await sharerPage.getByTestId("online-ready").click();
    await expect(sharerPage.getByTestId("match-table")).toBeVisible();
    await passSetup([
      { page: hostPage, toss: "first" },
      { page: sharerPage, toss: "second" },
    ]);
    const endTurn = hostPage.getByRole("button", { name: "End Turn", exact: true }).first();
    await expect(endTurn).toBeEnabled({ timeout: 20_000 });
    await endTurn.click();
    await clickHeaderButton(hostPage, "Concede");
    await hostPage.getByRole("button", { name: "Concede game" }).click();
    await expect(sharerPage.getByTestId("game-result")).toBeVisible();
    const score = await resultScore(sharerPage);
    const href = await sharerPage.getByTestId("online-watch-replay").getAttribute("href");
    const matchId = /\/you\/matches\/([^/]+)\/replay$/.exec(href!)![1]!;
    await expect
      .poll(
        async () => (await sharerPage.request.get(`/api/me/matches/${matchId}/replay`)).status(),
        { timeout: 20_000 },
      )
      .toBe(200);

    // Quem jogou copia o link no replay, no assento dele.
    await sharerPage.goto(`/you/matches/${matchId}/replay`);
    const copy = sharerPage.getByTestId("replay-copy-link");
    await expect(copy).toBeVisible();
    for (const viewport of VIEWPORTS) {
      await sharerPage.setViewportSize(viewport);
      await expectShareFits(sharerPage);
      const before = (await copy.boundingBox())!;
      await copy.click();
      await expect(copy).toHaveAttribute("data-state", "copied");
      expect((await copy.boundingBox())!.width).toBe(before.width);
      await shot(sharerPage, "copied");
      await expect(copy).toHaveAttribute("data-state", "idle", { timeout: 4_000 });
    }
    const link = await sharerPage.evaluate(() => navigator.clipboard.readText());
    expect(link).toBe(`${new URL(sharerPage.url()).origin}/replay/${matchId}?from=p2`);

    // Sem sessão: login e volta ao replay.
    const page = await visitor.newPage();
    await page.goto(link);
    await expect(page).toHaveURL(/\/login\?next=/);
    const account = E2E_EXTRA_ACCOUNTS[0]!;
    await page.getByTestId("login-email").fill(account.email);
    await page.getByTestId("login-password").fill(account.password);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(new RegExp(`/replay/${escapeRe(matchId)}\\?from=p2$`));
    const replay = page.getByTestId("replay");
    await expect(replay).toBeVisible({ timeout: 20_000 });
    // Senta no assento de quem compartilhou.
    await expect(page.getByTestId("replay-board").locator('[data-area="you"]')).toHaveAttribute(
      "data-seat",
      "p2",
    );
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(page.locator('a[aria-label="Back to home"]:visible').first()).toHaveAttribute(
      "href",
      "/",
    );

    for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
      await page.setViewportSize(viewport);
      // Jogada a jogada até o fim.
      await page.keyboard.press("Home");
      await expect(replay).toHaveAttribute("data-play", "0");
      await expectShareFits(page);
      await shot(page, "shared-start");
      let plays = 0;
      while ((await replay.getAttribute("data-done")) === null && plays < 100) {
        await page.keyboard.press("ArrowRight");
        plays += 1;
        await expect(replay).toHaveAttribute("data-play", String(plays));
      }
      expect(plays).toBeGreaterThan(3);
      // O placar final é do assento de quem compartilhou.
      await expectReplayScreen(page, score);
      await expect(replay).toHaveAttribute("data-done", "true");
      await shot(page, "shared-end");
      const close = page.getByRole("button", { name: "Close the log" });
      if (await close.isVisible()) await close.click();
    }

    // O link abre só o replay: o detalhe continua privado.
    expect((await page.request.get(`/api/me/matches/${matchId}`)).status()).toBe(404);
    await page.goto(`/you/matches/${matchId}`);
    await expect(page.getByTestId("you-match-not-found")).toBeVisible();
    await shot(page, "detail-private");

    // O link antigo também abre para quem não jogou, sem redirecionar.
    await page.goto(`/you/matches/${matchId}/replay`);
    await expect(page.getByTestId("replay")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`/you/matches/${escapeRe(matchId)}/replay$`));

    // No celular, o botão abre o compartilhamento do aparelho.
    const phone = await browser.newContext({
      storageState: await sharer.storageState(),
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await phone.addInitScript(() => {
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: async (data: { url: string }) => {
            (window as unknown as { shared?: string }).shared = data.url;
          },
        });
      });
      const phonePage = await phone.newPage();
      await phonePage.goto(`/you/matches/${matchId}/replay`);
      await phonePage.getByTestId("replay-copy-link").tap();
      await expect
        .poll(() => phonePage.evaluate(() => (window as unknown as { shared?: string }).shared))
        .toBe(link);
      await shot(phonePage, "phone");
    } finally {
      await phone.close();
    }
  } finally {
    await host.close();
    await sharer.close();
    await visitor.close();
  }
});
