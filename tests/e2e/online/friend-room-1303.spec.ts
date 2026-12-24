/**
 * E2E #1303: a sala com amigo na mesa do Play, com duas contas reais e o
 * servidor online de verdade: criar, entrar por link e por código, trocar de
 * deck, ficar pronto e cancelar, sair, sala cheia, assistir e outra aba.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  createRoom,
  enterRoomCode,
  joinRoomByCode,
  newAuthedContext,
  openFriendTable,
  selectLobbyDeck,
  startOnlineFixture,
  watchRoomByCode,
  type OnlineFixture,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "390x844", width: 390, height: 844 },
  { name: "844x390", width: 844, height: 390 },
] as const;

const overflowX = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const roomCode = async (page: Page) =>
  (await page.getByTestId("online-room-code").textContent())!.trim();

for (const viewport of VIEWPORTS) {
  test(`friend room from the table to the match at ${viewport.name}`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const size = { width: viewport.width, height: viewport.height };
    const contexts: BrowserContext[] = [];
    const open = async () => {
      const context = await newAuthedContext(browser, { viewport: size });
      contexts.push(context);
      return context.newPage();
    };
    try {
      const host = await open();
      const guest = await open();
      const third = await open();

      await createRoom(host, { name: "Ana", undo: true });
      const code = await roomCode(host);
      await expect(host.getByTestId("room-waiting")).toBeDisabled();
      await expect(host.getByTestId("online-leave")).toHaveText("Close room");
      expect(await overflowX(host), "waiting: overflow").toBeLessThanOrEqual(0);

      // Entrar pelo link: os dois se veem e o convidado lê que há undo.
      await guest.goto(`/online/room/${code}`);
      await expect(guest.getByTestId("online-lobby")).toBeVisible();
      await expect(guest.getByTestId("online-seat-p1")).toContainText("Undo allowed.");
      await expect(host.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");

      // Sala cheia por código: o erro fica no campo e oferece assistir.
      await openFriendTable(third);
      await enterRoomCode(third, code);
      await expect(third.getByTestId("join-error").filter({ visible: true })).toHaveText(
        "This room is full. You can watch instead.",
      );
      expect(await overflowX(third), "full: overflow").toBeLessThanOrEqual(0);

      await watchRoomByCode(third, code);
      await expect(third.getByTestId("online-watch-lobby")).toBeVisible();

      // Trocar de deck, ficar pronto e cancelar.
      await selectLobbyDeck(guest, "starter:annie");
      await expect(host.getByTestId("online-seat-p2")).toContainText("Annie");
      await selectLobbyDeck(guest, "starter:garen");
      await guest.getByTestId("online-ready").click();
      await expect(host.getByTestId("online-seat-p2")).toContainText("Garen. Ready.");
      await expect(guest.getByTestId("deck-change")).toBeDisabled();
      await guest.getByTestId("online-unready").click();
      await expect(host.getByTestId("online-seat-p2")).toContainText("Garen. Not ready yet.");

      // Sair: o anfitrião volta a esperar; entrar de novo, agora pelo código.
      await guest.getByTestId("online-leave").click();
      await expect(guest).toHaveURL(/\/online\?view=room$/);
      await expect(host.getByTestId("room-waiting")).toHaveText("Waiting for friend");
      await joinRoomByCode(guest, code, { name: "Bia" });
      await expect(guest.getByTestId("online-lobby")).toBeVisible();
      await expect(host.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");

      // Outra aba fica com o assento; "Use it here" traz de volta.
      const secondTab = await guest.context().newPage();
      await secondTab.goto(`/online/room/${code}`);
      await expect(secondTab.getByTestId("online-lobby")).toBeVisible();
      await expect(guest.getByTestId("play-notice")).toHaveText(
        "This room is open in another tab.",
      );
      await guest.getByTestId("room-use-here").click();
      await expect(guest.getByTestId("play-notice")).toHaveCount(0);
      await expect(secondTab.getByTestId("play-notice")).toHaveText(
        "This room is open in another tab.",
      );
      await secondTab.close();

      // Fechar a aba do convidado avisa; o mesmo link traz de volta.
      await guest.goto("about:blank");
      await expect(host.getByTestId("presence-notice")).toHaveText(/lost connection\.$/);
      await guest.goto(`/online/room/${code}`);
      await expect(host.getByTestId("presence-notice")).toHaveCount(0);

      await testInfo.attach(`room-${viewport.name}`, {
        body: await host.screenshot(),
        contentType: "image/png",
      });
      await host.getByTestId("online-ready").click();
      await guest.getByTestId("online-ready").click();
      await expect(host.getByTestId("match-table")).toBeVisible();
      await expect(guest.getByTestId("match-table")).toBeVisible();
    } finally {
      for (const context of contexts) await context.close().catch(() => undefined);
    }
  });
}

test("the host closing the room sends the friend back to Friend mode", async ({ browser }) => {
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
  try {
    const host = await contextA.newPage();
    const guest = await contextB.newPage();
    await createRoom(host);
    const code = await roomCode(host);
    await guest.goto(`/online/room/${code}`);
    await expect(guest.getByTestId("online-lobby")).toBeVisible();

    await host.getByTestId("online-leave").click();
    await expect(host).toHaveURL(/\/online\?view=room$/);
    await expect(guest.getByTestId("play-notice")).toHaveText("The host closed the room.");
    await expect(guest.getByTestId("play-go")).toHaveText("Create a room");

    // O código fechado volta para o campo, com o aviso.
    await guest.goto(`/online/room/${code}`);
    await expect(guest.getByTestId("join-error").filter({ visible: true })).toHaveText(
      "No room with this code. Check it with your friend.",
    );
    await expect(guest.getByTestId("room-code-input").filter({ visible: true })).toHaveValue(code);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

/** Repassa o socket ao servidor com atraso, para o "Creating room" durar; conta as aberturas. */
async function slowSocket(page: Page, delayMs: number): Promise<{ opened: number }> {
  const sockets = { opened: 0 };
  await page.routeWebSocket(/\/ws(\?|$)/, (route) => {
    sockets.opened += 1;
    const server = route.connectToServer();
    server.onMessage((message) => setTimeout(() => route.send(message), delayMs));
  });
  return sockets;
}

for (const viewport of VIEWPORTS.slice(0, 2)) {
  test(`the site menu stays and the table does not move at ${viewport.name}`, async ({
    browser,
  }) => {
    const size = { width: viewport.width, height: viewport.height };
    const contextA = await newAuthedContext(browser, { viewport: size });
    const contextB = await newAuthedContext(browser, { viewport: size });
    try {
      const host = await contextA.newPage();
      const guest = await contextB.newPage();
      const sockets = await slowSocket(host, 1_500);
      const menu = host.getByTestId(viewport.width >= 980 ? "site-sidebar" : "mobile-tab-bar");

      await openFriendTable(host);
      await host.getByTestId("play-go").click();
      await expect(host.getByTestId("room-cancel")).toBeVisible();
      const before = (await host.getByTestId("prematch").boundingBox())!;
      await expect(host.getByTestId("online-lobby")).toBeVisible();
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("link", { name: "Play", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const after = (await host.getByTestId("prematch").boundingBox())!;
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(after[key] - before[key]), `prematch ${key}`).toBeLessThanOrEqual(1);
      }

      // Da sala até a partida, o mesmo socket.
      const inRoom = sockets.opened;
      const code = await roomCode(host);
      await guest.goto(`/online/room/${code}`);
      await host.getByTestId("online-ready").click();
      await guest.getByTestId("online-ready").click();
      await expect(host.getByTestId("match-table")).toBeVisible();
      await expect(menu).toBeHidden();
      expect(sockets.opened).toBe(inRoom);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}

test("a friend entering by code never shows as disconnected to the host", async ({ browser }) => {
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
  try {
    const host = await contextA.newPage();
    const guest = await contextB.newPage();
    await createRoom(host);
    const code = await roomCode(host);
    await host.evaluate(() => {
      const state = window as unknown as { dropped: boolean };
      state.dropped = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="presence-notice"]') !== null) {
          state.dropped = true;
        }
      }).observe(document.body, { subtree: true, childList: true });
    });

    await joinRoomByCode(guest, code);
    await expect(guest.getByTestId("online-lobby")).toBeVisible();
    await guest.getByTestId("online-ready").click();
    await expect(host.getByTestId("online-seat-p2")).toHaveAttribute("data-ready", "true");
    expect(await host.evaluate(() => (window as unknown as { dropped: boolean }).dropped)).toBe(
      false,
    );
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("Back to Play in the old tab leaves the other tab in the match", async ({ browser }) => {
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
  try {
    const oldTab = await contextA.newPage();
    const guest = await contextB.newPage();
    await createRoom(oldTab);
    const code = await roomCode(oldTab);
    const newTab = await contextA.newPage();
    await newTab.goto(`/online/room/${code}`);
    await expect(oldTab.getByTestId("play-notice")).toBeVisible();

    await guest.goto(`/online/room/${code}`);
    await newTab.getByTestId("online-ready").click();
    await guest.getByTestId("online-ready").click();
    await expect(newTab.getByTestId("match-table")).toBeVisible();

    await expect(oldTab.getByTestId("online-leave")).toHaveText("Back to Play");
    await oldTab.getByTestId("online-leave").click();
    await expect(oldTab).toHaveURL(/\/online\?view=room$/);
    await newTab.reload();
    await expect(newTab.getByTestId("match-table")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
