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
