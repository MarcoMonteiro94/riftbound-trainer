/**
 * E2E de saída do lobby online (#949): sair antes do Ready não deixa assento
 * fantasma nem prende quem fica; fechar a aba do host no lobby e reabrir o
 * mesmo link retoma p1 (token em localStorage, #950). Roda em desktop e mobile.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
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

const SEED = 7;

const VIEWPORTS: ReadonlyArray<{ readonly name: string; readonly options: BrowserContextOptions }> =
  [
    { name: "desktop", options: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ];

interface OnlineContext {
  readonly context: BrowserContext;
  readonly page: Page;
}

async function openContext(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<OnlineContext> {
  const context = await newAuthedContext(browser, options);
  const page = await context.newPage();
  return { context, page };
}

async function createRoom(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<{ readonly context: BrowserContext; readonly page: Page; readonly code: string }> {
  const { context, page } = await openContext(browser, options);
  await page.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(page);
  await page.getByTestId("online-create-name").fill("Ana");
  await page.getByTestId("online-create").click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await page.getByTestId("online-room-code").textContent())!.trim();
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return { context, page, code };
}

async function joinByLink(
  browser: Browser,
  options: BrowserContextOptions,
  code: string,
): Promise<{ readonly context: BrowserContext; readonly page: Page }> {
  const { context, page } = await openContext(browser, options);
  await page.goto(`/online/room/${code}`);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return { context, page };
}

for (const { name, options } of VIEWPORTS) {
  test(`lobby leave: host leaves before Ready and the remaining guest leaves the waiting state (${name})`, async ({
    browser,
  }, testInfo) => {
    const host = await createRoom(browser, options);
    const guest = await joinByLink(browser, options, host.code);
    let extra: BrowserContext | null = null;
    try {
      const sessionKey = `riftbound.online.session.${host.code}`;
      await expect(host.page.getByTestId("online-seat-p2")).toContainText("Player 2");
      await expect(guest.page.getByTestId("online-lobby-status")).toContainText(
        "Your opponent is here",
      );

      // Host leaves the lobby before pressing Ready.
      await host.page.getByTestId("online-leave").click();
      await expect(host.page).toHaveURL(/\/online$/);
      expect(
        await host.page.evaluate((key) => window.localStorage.getItem(key), sessionKey),
      ).toBeNull();

      // The guest does not stay waiting for an absent host: it returns to the hub with a notice.
      await expect(guest.page).toHaveURL(/\/online$/);
      await expect(guest.page.getByTestId("online-hub-notice")).toContainText(/room was closed/i);
      await expect(guest.page.getByTestId("online-lobby")).toHaveCount(0);
      expect(
        await guest.page.evaluate((key) => window.localStorage.getItem(key), sessionKey),
      ).toBeNull();
      await testInfo.attach(`host-left-guest-hub-${name}`, {
        body: await guest.page.screenshot(),
        contentType: "image/png",
      });

      // The closed room code is gone, not "Room is full".
      extra = await newAuthedContext(browser, options);
      const late = await extra.newPage();
      await late.goto(`/online/room/${host.code}`);
      await expect(late.getByTestId("online-room-error")).toBeVisible();
      await expect(late.getByTestId("online-room-error")).toContainText(/not found/i);
      await expect(late.getByTestId("online-room-error")).not.toContainText(/Room is full/i);
    } finally {
      await extra?.close().catch(() => undefined);
      await guest.context.close().catch(() => undefined);
      await host.context.close().catch(() => undefined);
    }
  });

  test(`lobby leave: guest leaves before start and the host receives a new guest (${name})`, async ({
    browser,
  }, testInfo) => {
    const host = await createRoom(browser, options);
    const guest = await joinByLink(browser, options, host.code);
    let replacement: OnlineContext | null = null;
    try {
      const sessionKey = `riftbound.online.session.${host.code}`;
      await expect(host.page.getByTestId("online-seat-p2")).toContainText("Player 2");

      // The host is ready when the guest leaves: the host must not stay waiting for that guest.
      await host.page.getByTestId("online-ready").click();
      await expect(host.page.getByTestId("online-lobby-status")).toContainText(
        "Waiting for Player 2 to get ready",
      );
      await guest.page.getByTestId("online-leave").click();
      await expect(guest.page).toHaveURL(/\/online$/);
      expect(
        await guest.page.evaluate((key) => window.localStorage.getItem(key), sessionKey),
      ).toBeNull();

      await expect(host.page.getByTestId("presence-notice")).toHaveCount(0);
      await expect(host.page.getByTestId("online-lobby-status")).toContainText(
        "Waiting for an opponent to join",
      );
      await expect(host.page.getByTestId("online-seat-p2")).toContainText("No one here yet");
      await expect(host.page.getByTestId("online-seat-p1")).toHaveAttribute("data-ready", "true");

      // A new guest joins into the freed p2 seat instead of receiving "Room is full".
      replacement = await joinByLink(browser, options, host.code);
      await expect(replacement.page.getByTestId("online-room-error")).toHaveCount(0);
      await expect(replacement.page.getByTestId("online-seat-p2")).toHaveAttribute(
        "data-you",
        "true",
      );
      await expect(replacement.page.getByTestId("online-lobby-status")).toContainText(
        "Ana is ready. Press Ready to start.",
      );
      await replacement.page.getByTestId("online-ready").click();
      await expect(host.page.getByTestId("match-table")).toBeVisible();
      await expect(replacement.page.getByTestId("match-table")).toBeVisible();
      await expect(replacement.page.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
      await testInfo.attach(`guest-replaced-host-table-${name}`, {
        body: await host.page.screenshot(),
        contentType: "image/png",
      });
    } finally {
      await replacement?.context.close().catch(() => undefined);
      await guest.context.close().catch(() => undefined);
      await host.context.close().catch(() => undefined);
    }
  });

  test(`lobby leave: closing the host tab in the lobby and reopening the link resumes p1 (${name})`, async ({
    browser,
  }, testInfo) => {
    const host = await createRoom(browser, options);
    let reopened: Page | null = null;
    try {
      const sessionKey = `riftbound.online.session.${host.code}`;
      await expect(host.page.getByTestId("online-seat-p1")).toHaveAttribute("data-you", "true");
      const storedBefore = await host.page.evaluate(
        (key) => window.localStorage.getItem(key),
        sessionKey,
      );
      expect(storedBefore).not.toBeNull();

      // Close the host tab while still alone in the lobby, then reopen the same link.
      await host.page.close();
      reopened = await host.context.newPage();
      await reopened.goto(`/online/room/${host.code}`);
      await expect(reopened.getByTestId("online-lobby")).toBeVisible();
      await expect(reopened.getByTestId("online-seat-p1")).toHaveAttribute("data-you", "true");
      await expect(reopened.getByTestId("online-seat-p1")).toContainText("Ana");
      await expect(reopened.getByTestId("online-seat-p1")).toHaveAttribute(
        "data-connected",
        "true",
      );
      await expect(reopened.getByTestId("online-seat-p2")).not.toHaveAttribute("data-you", "true");
      await expect(reopened.getByTestId("online-seat-p2")).toContainText("No one here yet");
      await expect(reopened.getByTestId("online-lobby-status")).toContainText(
        "Waiting for an opponent to join",
      );
      expect(reopened.url()).not.toContain(storedBefore!);
      expect(await reopened.evaluate((key) => window.localStorage.getItem(key), sessionKey)).toBe(
        storedBefore,
      );
      await testInfo.attach(`host-tab-reopened-lobby-${name}`, {
        body: await reopened.screenshot(),
        contentType: "image/png",
      });
    } finally {
      await reopened?.close().catch(() => undefined);
      await host.context.close().catch(() => undefined);
    }
  });
}
