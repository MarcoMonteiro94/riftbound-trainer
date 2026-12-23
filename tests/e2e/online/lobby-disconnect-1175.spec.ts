/**
 * E2E #1175: fechar a aba (queda do WebSocket, sem Leave) no lobby não pode
 * apagar a sala em ~30 s. Com TTL de abandono curto e sweep rápido no fixture,
 * o host fecha a aba sozinho e reabre o link depois da janela antiga: a sala
 * volta com p1, o mesmo nome e seed; o convite ainda aceita um convidado.
 * Com os dois assentos fechados antes do Ready, ambos retomam o mesmo lobby.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";

const SEED = 77;
const ABANDONED_TTL_MS = 1_500;
const SWEEP_INTERVAL_MS = 200;
const WAIT_AFTER_TTL_MS = ABANDONED_TTL_MS + SWEEP_INTERVAL_MS * 4;

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: {
      ONLINE_ABANDONED_ROOM_TTL_MS: String(ABANDONED_TTL_MS),
      ONLINE_SWEEP_INTERVAL_MS: String(SWEEP_INTERVAL_MS),
    },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const VIEWPORTS: ReadonlyArray<{ readonly name: string; readonly options: BrowserContextOptions }> =
  [
    { name: "desktop", options: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ];

async function authedContext(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, options);
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function createLobby(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<{ readonly context: BrowserContext; readonly page: Page; readonly code: string }> {
  const context = await authedContext(browser, options);
  const page = await context.newPage();
  await page.goto(`/online?seed=${SEED}`);
  await createRoom(page, { name: "Ana" });
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await page.getByTestId("online-room-code").textContent())!.trim();
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return { context, page, code };
}

async function joinLobby(
  browser: Browser,
  options: BrowserContextOptions,
  code: string,
): Promise<{ readonly context: BrowserContext; readonly page: Page }> {
  const context = await authedContext(browser, options);
  const page = await context.newPage();
  await page.goto(`/online/room/${code}`);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return { context, page };
}

for (const { name, options } of VIEWPORTS) {
  test(`lobby survives the host WS drop past the abandoned TTL and resumes p1 with the same seed (${name})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const host = await createLobby(browser, options);
    let guest: { readonly context: BrowserContext; readonly page: Page } | null = null;
    try {
      const sessionKey = `riftbound.online.session.${host.code}`;
      await expect(host.page.getByTestId("online-lobby")).toHaveAttribute(
        "data-seed",
        String(SEED),
      );
      await expect(host.page.getByTestId("online-seat-p1")).toHaveAttribute("data-you", "true");
      await expect(host.page.getByTestId("online-seat-p1")).toContainText("Ana");
      const storedBefore = await host.page.evaluate(
        (key) => window.localStorage.getItem(key),
        sessionKey,
      );
      expect(storedBefore).not.toBeNull();

      // Close the host tab without pressing Leave: the WS drops.
      await host.page.close();
      await new Promise((resolve) => setTimeout(resolve, WAIT_AFTER_TTL_MS));

      const reopened = await host.context.newPage();
      await reopened.goto(`/online/room/${host.code}`);
      await expect(reopened.getByTestId("online-lobby")).toBeVisible();
      await expect(reopened.getByTestId("online-room-error")).toHaveCount(0);
      await expect(reopened.getByTestId("online-seat-p1")).toHaveAttribute("data-you", "true");
      await expect(reopened.getByTestId("online-seat-p1")).toContainText("Ana");
      await expect(reopened.getByTestId("online-seat-p1")).toHaveAttribute(
        "data-connected",
        "true",
      );
      await expect(reopened.getByTestId("online-lobby")).toHaveAttribute("data-seed", String(SEED));
      expect(await reopened.evaluate((key) => window.localStorage.getItem(key), sessionKey)).toBe(
        storedBefore,
      );
      await testInfo.attach(`host-resumed-lobby-${name}`, {
        body: await reopened.screenshot(),
        contentType: "image/png",
      });

      // The invite link shared before the drop still opens the lobby for a guest.
      guest = await joinLobby(browser, options, host.code);
      await expect(guest.page.getByTestId("online-seat-p2")).toHaveAttribute("data-you", "true");
      await expect(guest.page.getByTestId("online-lobby")).toHaveAttribute(
        "data-seed",
        String(SEED),
      );
      await expect(guest.page.getByTestId("online-seat-p1")).toContainText("Ana");
      await expect(reopened.getByTestId("online-seat-p2")).toHaveAttribute(
        "data-connected",
        "true",
      );
      await testInfo.attach(`guest-joined-surviving-lobby-${name}`, {
        body: await guest.page.screenshot(),
        contentType: "image/png",
      });
    } finally {
      await guest?.context.close().catch(() => undefined);
      await host.context.close().catch(() => undefined);
    }
  });
}

test("lobby survives both seats closing their tabs before Ready and resumes p1 and p2", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const host = await createLobby(browser, { viewport: { width: 1440, height: 900 } });
  let guest: { readonly context: BrowserContext; readonly page: Page } | null = null;
  try {
    guest = await joinLobby(browser, { viewport: { width: 1440, height: 900 } }, host.code);
    const sessionKey = `riftbound.online.session.${host.code}`;
    await expect(guest.page.getByTestId("online-seat-p2")).toHaveAttribute("data-you", "true");
    await expect(host.page.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
    const hostStored = await host.page.evaluate(
      (key) => window.localStorage.getItem(key),
      sessionKey,
    );
    const guestStored = await guest.page.evaluate(
      (key) => window.localStorage.getItem(key),
      sessionKey,
    );
    expect(hostStored).not.toBeNull();
    expect(guestStored).not.toBeNull();

    await Promise.all([host.page.close(), guest.page.close()]);
    await new Promise((resolve) => setTimeout(resolve, WAIT_AFTER_TTL_MS));

    const reopenedHost = await host.context.newPage();
    const reopenedGuest = await guest.context.newPage();
    await Promise.all([
      reopenedHost.goto(`/online/room/${host.code}`),
      reopenedGuest.goto(`/online/room/${host.code}`),
    ]);
    await expect(reopenedHost.getByTestId("online-lobby")).toBeVisible();
    await expect(reopenedGuest.getByTestId("online-lobby")).toBeVisible();
    await expect(reopenedHost.getByTestId("online-room-error")).toHaveCount(0);
    await expect(reopenedGuest.getByTestId("online-room-error")).toHaveCount(0);
    await expect(reopenedHost.getByTestId("online-seat-p1")).toHaveAttribute("data-you", "true");
    await expect(reopenedHost.getByTestId("online-seat-p1")).toContainText("Ana");
    await expect(reopenedGuest.getByTestId("online-seat-p2")).toHaveAttribute("data-you", "true");
    await expect(reopenedHost.getByTestId("online-lobby")).toHaveAttribute(
      "data-seed",
      String(SEED),
    );
    await expect(reopenedGuest.getByTestId("online-lobby")).toHaveAttribute(
      "data-seed",
      String(SEED),
    );
    expect(await reopenedHost.evaluate((key) => window.localStorage.getItem(key), sessionKey)).toBe(
      hostStored,
    );
    expect(
      await reopenedGuest.evaluate((key) => window.localStorage.getItem(key), sessionKey),
    ).toBe(guestStored);
    await testInfo.attach("both-seats-resumed-lobby-host", {
      body: await reopenedHost.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("both-seats-resumed-lobby-guest", {
      body: await reopenedGuest.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await guest?.context.close().catch(() => undefined);
    await host.context.close().catch(() => undefined);
  }
});
