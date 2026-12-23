/**
 * E2E #1035 (online): loading skeletons keep the same column/box as the lobby
 * and live table (no CLS while joining or reconnecting), and the lobby fits
 * the phone viewports without vertical/horizontal page scroll while keeping
 * 44px touch targets. Uses the real online server and UI (no injected state);
 * the WebSocket is only held back to observe the loading frame.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createRoom, newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

const HOLD_KEY = "rb-hold-ws";

async function useFixtureSocket(context: BrowserContext): Promise<void> {
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

async function installObserver(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const store = { total: 0, entries: [] as unknown[] };
    (window as unknown as { __cls?: typeof store }).__cls = store;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as unknown as { value: number; hadRecentInput: boolean };
        if (shift.hadRecentInput) continue;
        store.total += shift.value;
        store.entries.push({ value: shift.value, startTime: entry.startTime });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

async function installHeldWebSocket(context: BrowserContext): Promise<void> {
  await context.addInitScript((holdKey) => {
    interface Pending {
      release(): void;
    }
    const native = window.WebSocket;
    const pending: Pending[] = [];
    (window as unknown as { __releaseOnlineSockets?: () => void }).__releaseOnlineSockets = () => {
      for (const item of pending.splice(0)) item.release();
    };
    let hold = false;
    try {
      hold = window.localStorage.getItem(holdKey) === "1";
    } catch {
      hold = false;
    }
    if (!hold) return;
    class HeldWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readonly CONNECTING = 0;
      readonly OPEN = 1;
      readonly CLOSING = 2;
      readonly CLOSED = 3;
      readonly url: string;
      readonly protocol = "";
      readonly extensions = "";
      binaryType = "blob";
      readyState = 0;
      onopen: ((event: Event) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      private real: WebSocket | null = null;
      private readonly queue: string[] = [];
      private closed = false;

      constructor(url: string | URL, protocols?: string | string[]) {
        this.url = String(url);
        const item: Pending = {
          release: () => {
            if (this.closed) return;
            const socket =
              protocols === undefined ? new native(this.url) : new native(this.url, protocols);
            this.real = socket;
            socket.onopen = (event) => {
              this.readyState = socket.readyState;
              this.onopen?.(event);
            };
            socket.onmessage = (event) => this.onmessage?.(event);
            socket.onerror = (event) => this.onerror?.(event);
            socket.onclose = (event) => {
              this.readyState = socket.readyState;
              this.onclose?.(event);
            };
            for (const data of this.queue.splice(0)) socket.send(data);
          },
        };
        pending.push(item);
      }

      send(data: string): void {
        if (this.real !== null && this.real.readyState === 1) this.real.send(data);
        else this.queue.push(data);
      }

      close(code?: number, reason?: string): void {
        this.closed = true;
        if (this.real !== null) {
          this.real.close(code, reason);
          return;
        }
        this.readyState = 3;
        const event = { code: code ?? 1000, reason: reason ?? "" } as CloseEvent;
        this.onclose?.(event);
      }

      addEventListener(): void {}
      removeEventListener(): void {}
      dispatchEvent(): boolean {
        return true;
      }
    }
    Object.defineProperty(window, "WebSocket", { value: HeldWebSocket, writable: true });
  }, HOLD_KEY);
}

async function openRoom(page: Page, name: string, seed = 7): Promise<string> {
  await page.goto(`/online?seed=${seed}`);
  await createRoom(page, { name });
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  const code = (await page.getByTestId("online-room-code").textContent())!.trim();
  return code;
}

async function releaseSockets(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __releaseOnlineSockets?: () => void }).__releaseOnlineSockets?.();
  });
}

async function clsOf(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __cls?: { total: number } }).__cls?.total ?? 0,
  );
}

async function mainBox(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const box = main.getBoundingClientRect();
    return {
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.round(box.width),
      h: Math.round(box.height),
    };
  });
}

test("watch, room and reconnect skeletons keep the layout with zero CLS (#1035)", async ({
  browser,
}) => {
  const hostContext = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  await useFixtureSocket(hostContext);
  const host = await hostContext.newPage();
  const code = await openRoom(host, "Ana");

  try {
    // Spectator watch lobby: skeleton -> lobby keeps the centered 720px column.
    const watchContext = await newAuthedContext(browser, {
      viewport: { width: 1440, height: 900 },
    });
    await useFixtureSocket(watchContext);
    await watchContext.addInitScript((key) => {
      try {
        localStorage.setItem(key, "1");
      } catch {}
    }, HOLD_KEY);
    await installObserver(watchContext);
    await installHeldWebSocket(watchContext);
    const watch = await watchContext.newPage();
    await watch.goto(`/online/watch/${code}`);
    await expect(watch.getByTestId("online-watch-loading")).toBeVisible();
    await watch.waitForTimeout(150);
    const watchSkeletonBox = await mainBox(watch);
    expect(await clsOf(watch), "watch skeleton pre-release CLS").toBeLessThan(0.01);
    await releaseSockets(watch);
    await expect(watch.getByTestId("online-watch-lobby")).toBeVisible();
    await watch.waitForTimeout(400);
    const watchLobbyBox = await mainBox(watch);
    expect(await clsOf(watch), "watch skeleton -> lobby CLS").toBeLessThan(0.01);
    expect(watchLobbyBox.x, "watch main x").toBe(watchSkeletonBox.x);
    expect(watchLobbyBox.w, "watch main width").toBe(watchSkeletonBox.w);
    await watchContext.close();

    // Room join: skeleton -> lobby, then reconnect to the live table.
    const guestContext = await newAuthedContext(browser, {
      viewport: { width: 1440, height: 900 },
    });
    await useFixtureSocket(guestContext);
    await guestContext.addInitScript((key) => {
      try {
        localStorage.setItem(key, "1");
      } catch {}
    }, HOLD_KEY);
    await installObserver(guestContext);
    await installHeldWebSocket(guestContext);
    const guest = await guestContext.newPage();
    await guest.goto(`/online/room/${code}`);
    await expect(guest.getByTestId("online-room-loading")).toBeVisible();
    await guest.waitForTimeout(150);
    const roomSkeletonBox = await mainBox(guest);
    await releaseSockets(guest);
    await expect(guest.getByTestId("online-lobby")).toBeVisible();
    await guest.waitForTimeout(400);
    const roomLobbyBox = await mainBox(guest);
    expect(await clsOf(guest), "room skeleton -> lobby CLS").toBeLessThan(0.01);
    expect(roomLobbyBox.x, "room main x").toBe(roomSkeletonBox.x);
    expect(roomLobbyBox.w, "room main width").toBe(roomSkeletonBox.w);

    // Both players ready; the match table opens on the setup phase.
    await host.getByTestId("online-ready").click();
    await guest.getByTestId("online-ready").click();
    await expect(host.getByTestId("match-table")).toBeVisible();
    await expect(guest.getByTestId("match-table")).toBeVisible();

    // Live spectator: skeleton -> spectator table keeps zero load shift.
    const liveWatchContext = await newAuthedContext(browser, {
      viewport: { width: 1440, height: 900 },
    });
    await useFixtureSocket(liveWatchContext);
    await liveWatchContext.addInitScript((key) => {
      try {
        localStorage.setItem(key, "1");
      } catch {}
    }, HOLD_KEY);
    await installObserver(liveWatchContext);
    await installHeldWebSocket(liveWatchContext);
    const liveWatch = await liveWatchContext.newPage();
    await liveWatch.goto(`/online/watch/${code}`);
    await expect(liveWatch.getByTestId("online-watch-loading")).toBeVisible();
    await liveWatch.waitForTimeout(150);
    await releaseSockets(liveWatch);
    await expect(liveWatch.getByTestId("online-watch")).toBeVisible();
    await liveWatch.waitForTimeout(400);
    expect(await clsOf(liveWatch), "watch skeleton -> live table CLS").toBeLessThan(0.01);
    await liveWatchContext.close();

    // Reload the guest seat: held socket keeps the skeleton visible until released.
    await guest.reload({ waitUntil: "domcontentloaded" });
    await expect(guest.getByTestId("online-room-loading")).toBeVisible();
    await guest.waitForTimeout(150);
    const reconnectBox = await mainBox(guest);
    await releaseSockets(guest);
    await expect(guest.getByTestId("match-table")).toBeVisible();
    await guest.waitForTimeout(400);
    const tableBox = await mainBox(guest);
    expect(await clsOf(guest), "reconnect skeleton -> table CLS").toBeLessThan(0.01);
    expect(tableBox.x, "match table fills the viewport").toBe(0);
    expect(tableBox.w, "match table fills the viewport width").toBe(1440);
    // O esqueleto da sala vem com o menu do site (#1303): centrado na coluna ao lado dele.
    expect(reconnectBox.x + reconnectBox.w / 2, "skeleton stays centered").toBe((232 + 1440) / 2);
    await guestContext.close();
  } finally {
    await hostContext.close();
  }
});

async function expectLobbyFitsPhones(page: Page, testIds: string[]): Promise<void> {
  for (const viewport of [
    { name: "390x844", width: 390, height: 844 },
    { name: "360x740", width: 360, height: 740 },
    { name: "844x390", width: 844, height: 390 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(150);
    const metrics = await page.evaluate(() => {
      const root = document.querySelector("main");
      const interactive = 'button, a[href], input, select, [role="button"], [role="radio"]';
      const small: { name: string; w: number; h: number }[] = [];
      for (const element of root?.querySelectorAll<HTMLElement>(interactive) ?? []) {
        if (!element.checkVisibility()) continue;
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (rect.width < 43.5 || rect.height < 43.5) {
          small.push({
            name: (element.getAttribute("data-testid") ?? element.textContent ?? "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 40),
            w: Math.round(rect.width * 100) / 100,
            h: Math.round(rect.height * 100) / 100,
          });
        }
      }
      const tabBar = document.querySelector('[data-testid="mobile-tab-bar"]');
      return {
        // A sala tem o menu do site (#1303): o rodapé fica abaixo da dobra, como no
        // `/play`; a mesa e os seus botões cabem acima da barra de abas.
        mainBottom: root!.getBoundingClientRect().bottom,
        fold:
          tabBar !== null && tabBar.checkVisibility()
            ? tabBar.getBoundingClientRect().top
            : window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        small,
      };
    });
    expect(metrics.mainBottom, `${viewport.name}: table below the fold`).toBeLessThanOrEqual(
      metrics.fold + 0.5,
    );
    expect(metrics.scrollWidth, `${viewport.name}: horizontal page scroll`).toBeLessThanOrEqual(
      metrics.innerWidth,
    );
    expect(metrics.small, `${viewport.name}: touch targets under 44px`).toEqual([]);
    for (const testId of testIds) await expect(page.getByTestId(testId)).toBeVisible();
  }
}

test("the lobby fits phone viewports without page scroll and keeps touch targets (#1035)", async ({
  browser,
}) => {
  const hostContext = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  await useFixtureSocket(hostContext);
  const host = await hostContext.newPage();
  const code = await openRoom(host, "Ana");
  await expectLobbyFitsPhones(host, ["online-copy-invite", "online-leave"]);

  const phoneContext = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  await useFixtureSocket(phoneContext);
  const phone = await phoneContext.newPage();
  try {
    await phone.goto(`/online/room/${code}`);
    await expect(phone.getByTestId("online-lobby")).toBeVisible();
    await expect(phone.getByTestId("online-seat-p1")).toContainText("Ana");

    await expectLobbyFitsPhones(phone, ["online-ready", "online-leave"]);
  } finally {
    await phoneContext.close();
    await hostContext.close();
  }
});
