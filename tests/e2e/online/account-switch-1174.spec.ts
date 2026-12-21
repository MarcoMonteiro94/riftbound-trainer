/**
 * E2E #1174: numa sessão de browser que troca de conta, abrir o link da sala
 * com o token do assento guardado de outra conta não pode derrubar (close 4001)
 * a aba legítima que está jogando. O token velho é limpo e a aba nova tenta
 * entrar como novo assento conforme o estado da sala.
 */

import {
  expect,
  test,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;

async function onlineContext(
  browser: Parameters<typeof newAuthedContext>[0],
  options: BrowserContextOptions = {},
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, options);
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function authCookies(context: BrowserContext) {
  return (await context.cookies()).filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
  );
}

/** Swaps the browser profile's auth session to another account, keeping localStorage. */
async function switchAccountTo(target: BrowserContext, source: BrowserContext): Promise<void> {
  const cookies = await authCookies(source);
  expect(cookies.length, "source account cookies").toBeGreaterThan(0);
  await target.clearCookies();
  await target.addCookies(cookies);
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: page === pageA ? "Go first" : "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

test("another account's seat token is rejected without replacing the live player (#1174)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA = await onlineContext(browser);
  const contextB = await onlineContext(browser);
  let intruderTab: Page | null = null;
  try {
    const tabA = await contextA.newPage();
    const tabB = await contextB.newPage();

    await tabA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(tabA);
    await tabA.getByTestId("online-create-name").fill("Ana");
    await tabA.getByTestId("online-create").click();
    await expect(tabA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await tabA.getByTestId("online-room-code").textContent())!.trim();
    await expect(tabA.getByTestId("online-lobby")).toBeVisible();

    await tabB.goto(`/online/room/${code}`);
    await expect(tabB.getByTestId("online-lobby")).toBeVisible();
    await tabA.getByTestId("online-ready").click();
    await tabB.getByTestId("online-ready").click();
    await expect(tabA.getByTestId("match-table")).toBeVisible();
    await expect(tabB.getByTestId("match-table")).toBeVisible();

    const sessionKey = `riftbound.online.session.${code}`;
    const tokenBefore = await tabA.evaluate((key) => window.localStorage.getItem(key), sessionKey);
    expect(tokenBefore).not.toBeNull();

    // Same browser profile: session cookies now belong to account B, while the
    // stored seat token still belongs to account A.
    await switchAccountTo(contextA, contextB);
    const intruder = await contextA.newPage();
    intruderTab = intruder;
    await intruder.goto(`/online/room/${code}`);

    // B is rejected for the full playing room (after the stale token is cleared).
    const intruderError = intruder.getByTestId("online-room-error");
    await expect(intruderError).toBeVisible();
    await expect(intruderError).not.toContainText("Seat belongs to another account");
    await expect(intruderError).toContainText("Room is full");
    await expect
      .poll(() => intruder.evaluate((key) => window.localStorage.getItem(key), sessionKey))
      .toBeNull();

    // A's legitimate tab was never replaced or disconnected.
    await expect(tabA.getByTestId("match-table")).toBeVisible();
    await expect(tabA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
    await expect(tabA.getByTestId("online-room-error")).toHaveCount(0);
    await expect(tabA.getByTestId("online-connection-banner")).toHaveCount(0);
    await expect(tabA.getByTestId("match-menu-toggle")).toBeEnabled();
    await testInfo.attach("account-switch-tabA-still-connected", {
      body: await tabA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("account-switch-intruder-rejected", {
      body: await intruder.screenshot(),
      contentType: "image/png",
    });

    // A keeps playing the same match to the first turn.
    await passInteractiveSetup(tabA, tabB);
    await expect(tabA.getByTestId("match-header")).toContainText("Turn 1");
    await expect(tabB.getByTestId("match-table")).toHaveAttribute("data-seq", /^[1-9]\d*$/);
    await expect(tabA.getByTestId("online-room-error")).toHaveCount(0);
  } finally {
    await intruderTab?.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});

test("a stale token from another account lets the new session join the open seat (#1174)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA = await onlineContext(browser);
  const contextB = await onlineContext(browser);
  try {
    const tabA = await contextA.newPage();
    await tabA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(tabA);
    await tabA.getByTestId("online-create-name").fill("Ana");
    await tabA.getByTestId("online-create").click();
    await expect(tabA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await tabA.getByTestId("online-room-code").textContent())!.trim();
    await expect(tabA.getByTestId("online-lobby")).toBeVisible();

    const sessionKey = `riftbound.online.session.${code}`;
    const tokenA = await tabA.evaluate((key) => window.localStorage.getItem(key), sessionKey);
    expect(tokenA).not.toBeNull();

    await switchAccountTo(contextA, contextB);
    const tabB = await contextA.newPage();
    await tabB.goto(`/online/room/${code}`);

    // The stale token is dropped and B joins the open p2 seat instead of looping.
    await expect(tabB.getByTestId("online-lobby")).toBeVisible();
    await expect(tabB.getByTestId("online-seat-p2")).toHaveAttribute("data-you", "true");
    await expect(tabB.getByTestId("online-room-error")).toHaveCount(0);
    await expect
      .poll(() => tabB.evaluate((key) => window.localStorage.getItem(key), sessionKey))
      .not.toBe(tokenA);
    const stored = await tabB.evaluate((key) => window.localStorage.getItem(key), sessionKey);
    expect(JSON.parse(stored ?? "{}")).toMatchObject({ seat: "p2" });

    // A's lobby tab was not replaced by B's recovery.
    await expect(tabA.getByTestId("online-lobby")).toBeVisible();
    await expect(tabA.getByTestId("online-lobby-error")).toHaveCount(0);
    await expect(tabA.getByTestId("online-connection-banner")).toHaveCount(0);
    await expect(tabA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
    await testInfo.attach("account-switch-tabA-lobby-intact", {
      body: await tabA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("account-switch-tabB-joined-p2", {
      body: await tabB.screenshot(),
      contentType: "image/png",
    });

    // Reloading B resumes its own new seat with no error loop.
    await tabB.reload();
    await expect(tabB.getByTestId("online-lobby")).toBeVisible();
    await expect(tabB.getByTestId("online-seat-p2")).toHaveAttribute("data-you", "true");
    await expect(tabB.getByTestId("online-room-error")).toHaveCount(0);
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});
